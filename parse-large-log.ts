import * as fs from 'fs';
const text = fs.readFileSync("/Users/shirazidev/Library/Application Support/Code/User/workspaceStorage/d8bca0366b45b62f60004c00b234f16d/GitHub.copilot-chat/chat-session-resources/18a81de7-d2ea-4d94-a681-30400f5a6e69/call_MHxTQVBzTmg3ZVdON2RYM0Z5TGk__vscode-1774216748782/content.txt", "utf8");
console.log(text.substring(text.indexOf("["), text.indexOf("[") + 1000));
