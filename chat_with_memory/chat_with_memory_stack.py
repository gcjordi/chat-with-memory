from aws_cdk import (
    Stack,
    aws_lambda as _lambda,
    aws_cognito as cognito,
    aws_iam as iam,
    RemovalPolicy,
    Duration,
    CfnOutput,
)
from constructs import Construct

class ChatWithMemoryStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # Create Cognito User Pool
        user_pool = cognito.UserPool(
            self, "ChatWithMemoryUserPool",
            user_pool_name="chat-with-memory-user-pool",
            self_sign_up_enabled=True,
            sign_in_aliases=cognito.SignInAliases(
                email=True
            ),
            user_verification=cognito.UserVerificationConfig(
                email_style=cognito.VerificationEmailStyle.CODE
            ),
            standard_attributes=cognito.StandardAttributes(
                email=cognito.StandardAttribute(
                    required=True,
                    mutable=True
                )
            ),
            password_policy=cognito.PasswordPolicy(
                min_length=8,
                require_lowercase=True,
                require_uppercase=True,
                require_digits=True,
                require_symbols=True
            ),
            removal_policy=RemovalPolicy.DESTROY
        )

        # Create Cognito User Pool Client
        user_pool_client = cognito.UserPoolClient(
            self, "ChatWithMemoryUserPoolClient",
            user_pool=user_pool,
            auth_flows=cognito.AuthFlow(
                user_password=True,
                user_srp=True
            ),
            o_auth=cognito.OAuthSettings(
                flows=cognito.OAuthFlows(
                    authorization_code_grant=True
                ),
                callback_urls=["http://localhost:4321/callback", "http://localhost:4322/callback"]
            )
        )

        # Create Lambda function
        hello_world_lambda = _lambda.Function(
            self, "HelloWorldFunction",
            runtime=_lambda.Runtime.NODEJS_18_X,
            code=_lambda.Code.from_asset("lambda/dist"),
            handler="hello.handler",
            timeout=Duration.seconds(120),
            memory_size=1024,
            environment={
                "NODE_ENV": "production",
                "MEM0_API_KEY": "your-mem0-api-key-here",
                "MEM0_ORG_NAME": "your-org-name",
                "MEM0_PROJECT_NAME": "chat-with-memory"
            }
        )

        # Add Bedrock permissions to Lambda
        bedrock_policy = iam.PolicyStatement(
            effect=iam.Effect.ALLOW,
            actions=[
                "bedrock:InvokeModel",
                "bedrock:InvokeModelWithResponseStream"
            ],
            resources=["*"]  # You can restrict this to specific model ARNs if needed
        )
        
        hello_world_lambda.add_to_role_policy(bedrock_policy)

        # Create Lambda URL with no authentication (handled in Lambda)
        lambda_url = hello_world_lambda.add_function_url(
            auth_type=_lambda.FunctionUrlAuthType.NONE,
            cors=_lambda.FunctionUrlCorsOptions(
                allowed_origins=["http://localhost:4321"],
                allowed_methods=[_lambda.HttpMethod.ALL],
                allowed_headers=["*"],
                allow_credentials=True
            )
        )

        # Output the User Pool ID and Client ID
        self.user_pool_id = user_pool.user_pool_id
        self.user_pool_client_id = user_pool_client.user_pool_client_id
        self.lambda_url = lambda_url.url
        
        # Add CloudFormation outputs
        CfnOutput(self, "UserPoolId", value=user_pool.user_pool_id)
        CfnOutput(self, "UserPoolClientId", value=user_pool_client.user_pool_client_id)
        CfnOutput(self, "LambdaUrl", value=lambda_url.url) 