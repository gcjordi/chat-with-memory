#!/usr/bin/env python3
from aws_cdk import App
from chat_with_memory.chat_with_memory_stack import ChatWithMemoryStack

app = App()
ChatWithMemoryStack(app, "ChatWithMemoryStack",
    # The profile name will be used from your AWS credentials file
    # You can specify the profile name when running cdk commands:
    # cdk deploy --profile your-profile-name
)

app.synth() 