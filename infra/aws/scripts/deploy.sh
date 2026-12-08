#!/bin/bash

# Deploys one stage of the RPC proxy's infrastructure.
# Usage: ./deploy.sh <action> [environment], e.g. ./deploy.sh infra staging

SCRIPTS_DIR=$(dirname "$0")
ROOT_DIR=$(dirname "$0")/..

# shellcheck source-path=SCRIPTDIR source=helpers.sh
source "$SCRIPTS_DIR/helpers.sh"

# Disable automatic pagination for AWS CLI commands
export AWS_PAGER=""

ACTION=${1}
ENVIRONMENT=${2}
CONFIG_FILE="${ROOT_DIR}/deploy-config.json"

get_aws_account_id() {
    print_info "Checking AWS credentials..."
    ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text 2> /dev/null)
    if [ -z "$ACCOUNT_ID" ]; then
        print_error "AWS credentials not configured. Please run 'aws configure' first."
        exit 1
    fi
    print_debug "AWS Account ID: $ACCOUNT_ID"
}

# Reads the global settings, then the stage's parameters from deploy-config.json.
# For "staging" it sets STACK_NAME=seance-api-staging and PARAMETERS to
# ("ProjectName=seance-api" "Environment=staging" "DomainName=andrejkolic.com" ...).
get_config() {
    print_info "Loading configuration for environment: $ENVIRONMENT from $CONFIG_FILE"

    PROJECT_NAME=$(jq -r ".project_name" "$CONFIG_FILE")
    REGION=$(jq -r ".region" "$CONFIG_FILE")
    PACKAGE_BUCKET="${PROJECT_NAME}-cf-templates-${ACCOUNT_ID}-${REGION}"

    print_debug "Project Name: $PROJECT_NAME"
    print_debug "Region: $REGION"
    print_debug "Package Bucket: $PACKAGE_BUCKET"

    if [ -z "$ENVIRONMENT" ]; then
        print_error "No environment given. Available: $(jq -r '.environments | keys | join(", ")' "$CONFIG_FILE")"
        exit 1
    fi
    if ! jq -e --arg env "$ENVIRONMENT" '.environments[$env]' "$CONFIG_FILE" > /dev/null 2>&1; then
        print_error "Configuration for environment '${ENVIRONMENT}' not found in .environments of ${CONFIG_FILE}"
        exit 1
    fi

    PARAMETERS=("ProjectName=${PROJECT_NAME}" "Environment=${ENVIRONMENT}")
    while IFS= read -r param; do
        PARAMETERS+=("$param")
    done < <(jq -r --arg env "$ENVIRONMENT" \
        '.environments[$env].parameters | to_entries[] | "\(.key)=\(.value)"' "$CONFIG_FILE")

    STACK_NAME="${PROJECT_NAME}-${ENVIRONMENT}"

    print_debug "Environment: $ENVIRONMENT"
    print_debug "Stack Name: $STACK_NAME"
    print_debug "Parameters: ${PARAMETERS[*]}"
}

package_artifacts() {
    print_info "Packaging artifacts..."

    if ! aws s3api head-bucket --bucket "$PACKAGE_BUCKET" 2> /dev/null; then
        if ! aws s3 mb s3://"$PACKAGE_BUCKET" --region "$REGION"; then
            print_error "Failed to create bucket $PACKAGE_BUCKET"
            exit 1
        fi
    fi

    # Uploads the nested templates and rewrites their TemplateURLs to the uploaded copies.
    if ! aws cloudformation package \
        --region "$REGION" \
        --template-file "${ROOT_DIR}/templates/main.yaml" \
        --s3-bucket "$PACKAGE_BUCKET" \
        --output-template-file "${ROOT_DIR}/packaged.template"; then
        print_error "Failed to package artifacts"
        exit 1
    fi
}

deploy_infrastructure() {
    print_info "Deploying infrastructure..."

    # The provider URL carries its key, so it is added here rather than to PARAMETERS, which
    # get_config logs. Without it, `aws cloudformation deploy` keeps the stack's current value;
    # a new stack fails, because RpcUpstreamUrl has no default.
    local parameters=("${PARAMETERS[@]}")
    if [ -n "${RPC_UPSTREAM_URL:-}" ]; then
        parameters+=("RpcUpstreamUrl=${RPC_UPSTREAM_URL}")
    else
        print_warning "RPC_UPSTREAM_URL is not set: keeping the stack's current provider URL"
    fi

    if ! aws cloudformation deploy \
        --region "$REGION" \
        --stack-name "$STACK_NAME" \
        --template-file "${ROOT_DIR}/packaged.template" \
        --capabilities CAPABILITY_NAMED_IAM \
        --parameter-overrides "${parameters[@]}" \
        --tags Solution="$PROJECT_NAME" Environment="$ENVIRONMENT" \
        --no-fail-on-empty-changeset; then
        print_error "Failed to deploy infrastructure"
        exit 1
    fi
    print_success "Infrastructure deployment completed!"
}

# Prints each output as "Key: Value", e.g. "ApiUrl: https://seance-api-staging.andrejkolic.com".
get_stack_outputs() {
    print_info "Retrieving stack outputs..."

    local outputs
    if ! outputs=$(aws cloudformation describe-stacks \
        --stack-name "$STACK_NAME" \
        --region "$REGION" \
        --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' \
        --output text); then
        print_error "Failed to retrieve stack information"
        exit 1
    fi

    while IFS=$'\t' read -r key value; do
        print_info "$key: $value"
    done <<< "$outputs"
}

# Uploads the built handler (dist/index.mjs from `pnpm build`) as the stage's function code,
# replacing the placeholder lambda.yaml creates, and waits until the function runs it.
deploy_lambda() {
    local bundle="${ROOT_DIR}/../../dist/index.mjs"
    local archive="${ROOT_DIR}/function.zip"

    if [ ! -f "$bundle" ]; then
        print_error "No $bundle: run 'pnpm build' first"
        exit 1
    fi

    local function_name
    if ! function_name=$(aws cloudformation describe-stacks \
        --stack-name "$STACK_NAME" \
        --region "$REGION" \
        --query "Stacks[0].Outputs[?OutputKey=='LambdaFunctionName'].OutputValue" \
        --output text) || [ -z "$function_name" ] || [ "$function_name" = "None" ]; then
        print_error "No LambdaFunctionName output in stack $STACK_NAME: deploy the infrastructure first"
        exit 1
    fi

    print_info "Deploying the handler to $function_name..."
    rm -f "$archive"
    # -j stores index.mjs at the archive's root, where the runtime looks for index.handler.
    zip -j -q "$archive" "$bundle"

    if ! aws lambda update-function-code \
        --region "$REGION" \
        --function-name "$function_name" \
        --zip-file "fileb://$archive" > /dev/null; then
        print_error "Failed to update the function code"
        exit 1
    fi
    if ! aws lambda wait function-updated-v2 --region "$REGION" --function-name "$function_name"; then
        print_error "The function did not finish updating"
        exit 1
    fi
    print_success "Lambda deployment completed!"
}

validate_template() {
    print_info "Validating CloudFormation templates..."

    for template in "${ROOT_DIR}"/templates/*.yaml; do
        print_debug "Validating $template"
        if ! aws cloudformation validate-template \
            --template-body "file://$template" \
            --region "$REGION" > /dev/null; then
            print_error "Invalid template: $template"
            exit 1
        fi
    done

    print_success "Template validation successful!"
}

print_help() {
    print_info "Usage: $0 <action> [environment]"
    print_info ""
    print_info "Available actions:"
    print_info "  help     - Show this help message"
    print_info "  validate - Validate the templates with CloudFormation"
    print_info "  infra    - Deploy the environment's stack"
    print_info "  lambda   - Upload dist/index.mjs as the environment's function code"
    print_info "  outputs  - Display the environment's stack outputs"
    print_info ""
    print_info "See deploy-config.json for available environments"
}

main() {
    case $ACTION in
        "help")
            print_help
            ;;
        "validate")
            check_dependencies
            get_aws_account_id
            REGION=$(jq -r ".region" "$CONFIG_FILE")
            validate_template
            ;;
        "infra")
            check_dependencies
            get_aws_account_id
            get_config
            package_artifacts
            deploy_infrastructure
            get_stack_outputs
            ;;
        "lambda")
            check_dependencies
            get_aws_account_id
            get_config
            deploy_lambda
            ;;
        "outputs")
            check_dependencies
            get_aws_account_id
            get_config
            get_stack_outputs
            ;;
        *)
            print_error "Unknown action: $ACTION"
            print_help
            exit 1
            ;;
    esac
}

# Only run main if script is executed directly (not sourced)
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
    main
fi
