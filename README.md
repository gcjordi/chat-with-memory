# Chat with Memory

This is a CDK application that creates an AWS infrastructure with:
- Cognito User Pool for authentication
- API Gateway with Cognito authorization
- Lambda function for handling API requests

## Prerequisites

- AWS CLI configured with appropriate credentials
- Python 3.9 or later
- AWS CDK CLI installed (`npm install -g aws-cdk`)

## Setup

1. Create a virtual environment and install dependencies:
```bash
python -m venv .venv
source .venv/bin/activate  # On Windows use: .venv\Scripts\activate
pip install -r requirements.txt
```

2. Bootstrap your AWS environment (if not already done):
```bash
cdk bootstrap
```

3. Deploy the stack:
```bash
cdk deploy
```

After deployment, the stack outputs will include:
- User Pool ID
- User Pool Client ID
- API Gateway URL

## Using the API

### User Registration and Authentication

1. Users can sign up using their email address through the Cognito User Pool
2. After registration, users will receive a verification code via email
3. After verification, users can sign in to get their authentication tokens

### Accessing the API

To access the API endpoint:
1. Sign in to get the ID token from Cognito
2. Include the token in the Authorization header of your API requests:
```
Authorization: Bearer <your-id-token>
```

The API endpoint will be available at: `{api-url}/hello`

## Security

- The API is protected with Cognito authentication
- All requests must include a valid JWT token
- CORS is enabled for all origins (you may want to restrict this in production)

## Cleanup

To remove all resources created by this stack:
```bash
cdk destroy
``` 