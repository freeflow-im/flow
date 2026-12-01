// What Calendar's assistant panel shares with Docs' (packages/docs/client/src/agent), as Mail's does: the protocol of the
// assistant's API, the stream reader, the one-line labels of tool calls and the Markdown of replies, imported from Docs'
// sources so the panels cannot drift apart; Vite bundles them (one React: vite.config.ts dedupes it).
export { CALENDAR_CHAT, CLIENT_TOOLS, MAX_CALENDARS_SHOWN, MAX_IMAGES_PER_MESSAGE, type AgentEvent, type AgentImage, type AgentTurnRequest, type CalendarContext, type ChatItem, type ClientToolCall, type ClientToolResult } from '../../../docs/shared/agent/protocol';
export { readAgentEvents } from '../../../docs/client/src/agent/stream';
export { toolLabel } from '../../../docs/client/src/agent/describe';
export { ChatMarkdown, ToolPictures } from '../../../docs/client/src/agent/ChatMarkdown';
// The web tools (prototype): the FreeFlow browser extension in this browser runs them.
export { browserExtensionPresent, checkBrowserExtension, isWebTool, runWebTool, webPicturesNote } from '../../../docs/client/src/agent/browserBridge';
// Images pasted, dropped or picked into the panel: prepared and kept as Docs' panel does (task #68).
export { useImageAttachments } from '../../../docs/client/src/agent/useImageAttachments';
export { IMAGE_MEDIA_TYPES } from '../../../docs/shared/agent/protocol';
