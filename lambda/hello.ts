// @ts-nocheck
// Polyfill for global crypto in AWS Lambda Node.js 18+
// @ts-ignore
(globalThis as any).crypto = require('crypto');

import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import jwt from 'jsonwebtoken';

// Import Mem0 with proper error handling
let MemoryClient: any;
try {
  console.log('Attempting to import Mem0...');
  const mem0Module = require('mem0ai');
  MemoryClient = mem0Module.MemoryClient;
  console.log('Mem0 MemoryClient imported successfully');
} catch (error) {
  console.error('Error importing Mem0:', error);
  MemoryClient = null;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ChatRequest {
  message: string;
  history: ChatMessage[];
}

interface ChatResponse {
  message: string;
  user_email: string;
}

interface ErrorResponse {
  error: string;
  message: string;
}

// Initialize Mem0 memory client with error handling
let memoryClient: any = null;
if (MemoryClient) {
  try {
    console.log('Initializing Mem0 memory client...');
    console.log('MEM0_API_KEY available:', !!process.env.MEM0_API_KEY);
    console.log('MEM0_ORG_NAME:', process.env.MEM0_ORG_NAME);
    console.log('MEM0_PROJECT_NAME:', process.env.MEM0_PROJECT_NAME);
    
    memoryClient = new MemoryClient({
      apiKey: process.env.MEM0_API_KEY || '',
      organizationName: process.env.MEM0_ORG_NAME || '',
      projectName: process.env.MEM0_PROJECT_NAME || '',
    });
    console.log('Mem0 memory client initialized successfully');
  } catch (memoryInitError) {
    console.error('Error initializing Mem0 memory client:', memoryInitError);
    console.error('Memory init error details:', JSON.stringify(memoryInitError, null, 2));
    memoryClient = null;
  }
} else {
  console.error('Mem0 MemoryClient class not available');
}

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  try {
    console.log("=== REQUEST DEBUG INFO ===");
    console.log("Event received:", JSON.stringify(event, null, 2));
    
    // Get HTTP method from the correct location
    const httpMethod = event.httpMethod || event.requestContext?.http?.method;
    console.log("HTTP Method:", httpMethod);
    console.log("Path:", event.path);
    console.log("Raw path:", event.rawPath);
    console.log("Request path:", event.requestContext?.path);
    console.log("Resource path:", event.resource);
    console.log("Path parameters:", event.pathParameters);
    console.log("Query string parameters:", event.queryStringParameters);
    console.log("Headers:", JSON.stringify(event.headers, null, 2));
    console.log("=== END DEBUG INFO ===");
    
    const headers = event.headers || {};
    const authHeader = headers.authorization || headers.Authorization || '';

    if (!authHeader.startsWith('Bearer ')) {
      return _response(401, {
        error: 'Missing or invalid authorization header',
        message: 'Please provide a valid Bearer token',
      });
    }

    const token = authHeader.split(' ')[1];
    const userEmail = verifyCognitoToken(token);

    // Determine the path from various possible sources
    const requestPath = event.rawPath || event.path || event.requestContext?.path || '/';
    console.log('Determined request path:', requestPath);

    // Handle memory management operations
    if (httpMethod === 'GET' && requestPath.includes('memories')) {
      console.log('Handling GET memories request');
      if (!memoryClient) {
        return _response(503, {
          error: 'Memory service unavailable',
          message: 'Mem0 memory service is not initialized',
        });
      }
      try {
        console.log('Retrieving all memories for user:', userEmail);
        const allMemories = await memoryClient.getAll({ userId: userEmail });
        console.log('Retrieved memories:', allMemories.length);
        return _response(200, {
          memories: allMemories,
          count: allMemories.length,
          user_email: userEmail,
        });
      } catch (memoryError) {
        console.error('Error retrieving memories:', memoryError);
        return _response(500, {
          error: 'Failed to retrieve memories',
          message: memoryError instanceof Error ? memoryError.message : 'Unknown error',
        });
      }
    }

    // Handle memory deletion
    if (httpMethod === 'DELETE' && requestPath.includes('memories')) {
      console.log('Handling DELETE memories request');
      if (!memoryClient) {
        return _response(503, {
          error: 'Memory service unavailable',
          message: 'Mem0 memory service is not initialized',
        });
      }
      try {
        console.log('Deleting all memories for user:', userEmail);
        await memoryClient.deleteAll({ userId: userEmail });
        console.log('All memories deleted successfully');
        return _response(200, {
          message: 'All memories deleted successfully',
          user_email: userEmail,
        });
      } catch (memoryError) {
        console.error('Error deleting memories:', memoryError);
        return _response(500, {
          error: 'Failed to delete memories',
          message: memoryError instanceof Error ? memoryError.message : 'Unknown error',
        });
      }
    }

    // Handle chat messages (POST) - default case for any POST request
    if (httpMethod === 'POST') {
      console.log('Handling POST chat request');
      const body: ChatRequest = JSON.parse(event.body || '{}');
      const userMessage = body.message || '';
      const conversationHistory = body.history || [];

      console.log('User message:', userMessage);
      console.log('Conversation history:', conversationHistory);
      console.log('User email:', userEmail);

      // Initialize memory search
      let relevantMemories = [];
      if (memoryClient) {
        try {
          console.log('=== MEMORY SEARCH DEBUG ===');
          console.log('Search query:', userMessage);
          console.log('User ID for search:', userEmail);
          
          // Use the Cognito user ID for consistent memory retrieval
          const userId = userEmail !== 'Unknown User' ? userEmail : `user_${Date.now()}`;
          console.log('Using consistent user ID for Mem0:', userId);
          
          // First try to get all memories for the user to ensure we have context
          const allMemories = await memoryClient.getAll({ 
            userId: userId,
            user_id: userId  // Mem0 requires user_id filter
          });
          console.log('All memories for user:', allMemories.length);
          
          // Then search for relevant memories based on the current message
          const searchResults = await memoryClient.search(userMessage, { 
            userId: userId,
            user_id: userId  // Mem0 requires user_id filter
          });
          console.log('Search results:', searchResults.length);
          
          // Combine all memories and search results, removing duplicates
          const allMemoryIds = new Set(allMemories.map(m => m.id));
          const searchResultIds = new Set(searchResults.map(m => m.id));
          
          // Use search results if available, otherwise use all memories
          relevantMemories = searchResults.length > 0 ? searchResults : allMemories;
          
          console.log('Final relevant memories to use:', relevantMemories.length);
          console.log('Relevant memories found:', relevantMemories.length);
          if (relevantMemories.length > 0) {
            console.log('Memory details:', JSON.stringify(relevantMemories, null, 2));
          } else {
            console.log('No relevant memories found for user:', userId);
          }
          console.log('=== END MEMORY SEARCH DEBUG ===');
        } catch (memorySearchError) {
          console.error('Error searching memories:', memorySearchError);
          console.error('Memory search error details:', JSON.stringify(memorySearchError, null, 2));
          // Continue without memory context if search fails
        }
      } else {
        console.log('Mem0 memory client not available, proceeding without memory context');
      }

      // Create Bedrock client
      const bedrockClient = new BedrockRuntimeClient({
        region: 'us-east-1',
      });

      // Prepare the prompt for Claude with memory context
      const systemPrompt = "You are a helpful AI assistant with memory. Use the provided memory context to give more personalized and contextual responses. Respond to the user's message in a conversational and helpful manner.";
      
      // Build conversation in Claude format: Human: message, Assistant: response
      let conversationText = "";
      
      // Add memory context if available
      if (relevantMemories && relevantMemories.length > 0) {
        console.log('=== ADDING MEMORY CONTEXT TO PROMPT ===');
        conversationText += "=== MEMORY CONTEXT ===\n";
        conversationText += "Based on previous conversations, I know the following about you:\n";
        relevantMemories.forEach((memory: any, index: number) => {
          // Access the memory content correctly - it's in the 'memory' field, not 'content'
          const memoryContent = memory.memory || memory.content || 'Unknown memory';
          console.log(`Adding memory ${index + 1}: ${memoryContent}`);
          conversationText += `• ${memoryContent}\n`;
        });
        conversationText += "=== END MEMORY CONTEXT ===\n\n";
        console.log('=== END MEMORY CONTEXT ADDITION ===');
      } else {
        console.log('No relevant memories to add to context');
      }
      
      // Add conversation history
      for (const msg of conversationHistory) {
        if (msg && msg.role && msg.content && 
            (msg.role === 'user' || msg.role === 'assistant') && 
            typeof msg.content === 'string' && msg.content.trim()) {
          if (msg.role === 'user') {
            conversationText += `Human: ${msg.content.trim()}\n\n`;
          } else if (msg.role === 'assistant') {
            conversationText += `Assistant: ${msg.content.trim()}\n\n`;
          }
        }
      }
      
      // Add the current user message
      if (userMessage && typeof userMessage === 'string' && userMessage.trim()) {
        conversationText += `Human: ${userMessage.trim()}\n\n`;
      }
      
      // Add the system prompt at the beginning if provided
      const prompt = systemPrompt ? `${systemPrompt}\n\n${conversationText}Assistant:` : `${conversationText}Assistant:`;

      console.log('=== FINAL PROMPT SENT TO AI ===');
      console.log('Prompt length:', prompt.length);
      console.log('Prompt preview (first 500 chars):', prompt.substring(0, 500));
      console.log('=== END PROMPT PREVIEW ===');

      const command = new InvokeModelCommand({
        modelId: 'anthropic.claude-v2',
        contentType: 'application/json',
        body: JSON.stringify({
          prompt: prompt,
          max_tokens_to_sample: 1000,
          temperature: 0.7,
        }),
      });

      const response = await bedrockClient.send(command);
      const responseBody = JSON.parse(new TextDecoder().decode(response.body));
      const aiResponse = responseBody.completion;

      console.log('AI response:', aiResponse);

      // Store the conversation in memory using Mem0
      if (memoryClient) {
        try {
          console.log('=== MEMORY STORAGE DEBUG ===');
          console.log('User message:', userMessage);
          console.log('AI response:', aiResponse);
          console.log('User ID for storage:', userEmail);
          
          // Use the Cognito user ID for consistent memory storage
          const userId = userEmail !== 'Unknown User' ? userEmail : `user_${Date.now()}`;
          console.log('Using consistent user ID for Mem0 storage:', userId);
          
          // Store the user message as a memory
          const userMemoryResult = await memoryClient.add(userMessage, { 
            userId: userId,
            user_id: userId,  // Mem0 requires user_id filter
            metadata: { 
              category: 'chat_conversation',
              timestamp: new Date().toISOString(),
              conversationId: Date.now().toString(),
              cognitoUserId: userId,  // Store the Cognito user ID for reference
              messageType: 'user_input'
            } 
          });
          console.log('User message stored in Mem0 memory:', userMemoryResult);
          
          // Store the AI response as a memory
          const aiMemoryResult = await memoryClient.add(aiResponse, { 
            userId: userId,
            user_id: userId,  // Mem0 requires user_id filter
            metadata: { 
              category: 'chat_conversation',
              timestamp: new Date().toISOString(),
              conversationId: Date.now().toString(),
              cognitoUserId: userId,  // Store the Cognito user ID for reference
              messageType: 'ai_response'
            } 
          });
          console.log('AI response stored in Mem0 memory:', aiMemoryResult);
          
          // Verify memory was stored by retrieving it
          const allMemories = await memoryClient.getAll({ 
            userId: userId,
            user_id: userId  // Mem0 requires user_id filter
          });
          console.log('Total memories for user:', allMemories.length);
          console.log('All memories for user:', JSON.stringify(allMemories, null, 2));
          console.log('=== END MEMORY STORAGE DEBUG ===');
          
        } catch (memoryError) {
          console.error('Error storing memory in Mem0:', memoryError);
          console.error('Memory error details:', JSON.stringify(memoryError, null, 2));
          // Continue even if memory storage fails
        }
      } else {
        console.log('Mem0 memory client not available, skipping memory storage');
      }

      return _response(200, {
        message: aiResponse,
        user_email: userEmail,
      });
    }

    console.log('No matching route found for:', httpMethod, requestPath);
    return _response(405, {
      error: 'Method not allowed',
      message: 'Only POST (chat), GET /memories, and DELETE /memories are supported',
    });

  } catch (error) {
    console.error('Error details:', error);
    console.error('Error stack:', error instanceof Error ? error.stack : 'No stack trace');
    return _response(500, {
      error: error instanceof Error ? error.message : 'Unknown error',
      message: 'Authentication failed or internal error.',
    });
  }
}

function _response(statusCode: number, body: ChatResponse | ErrorResponse): APIGatewayProxyResult {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
  };
}

// Basic decoder (replace with real verification logic if needed)
function verifyCognitoToken(token: string): string {
  try {
    const decoded = jwt.decode(token) as any;
    console.log('=== TOKEN DEBUG INFO ===');
    console.log('Decoded token:', JSON.stringify(decoded, null, 2));
    
    // Extract the Cognito user ID (sub) which is consistent across sessions
    const cognitoUserId = decoded?.sub;
    console.log('Cognito user ID (sub):', cognitoUserId);
    
    // Also try to get email for display purposes
    const email = decoded?.email || 
                  decoded?.username || 
                  decoded?.cognito?.username ||
                  'Unknown User';
    
    console.log('Extracted email/username:', email);
    console.log('Client ID:', decoded?.client_id);
    console.log('Issuer:', decoded?.iss);
    console.log('=== END TOKEN DEBUG ===');
    
    // Return the Cognito user ID for consistent memory storage
    // This ensures the same user gets the same memories across sessions
    const finalUserId = cognitoUserId || email;
    console.log('Final user ID for memory operations:', finalUserId);
    return finalUserId;
  } catch (error) {
    console.error('Token verification error:', error);
    return 'Unknown User';
  }
}
