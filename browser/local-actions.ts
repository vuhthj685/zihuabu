// Server actions aren't part of the static build. Interactive browser-mode
// operations go through the local DocumentStore instead.
const unavailable = async () => ({ error: "This action is unavailable in the browser edition." })
export const renameItem = unavailable
export const setDocumentIcon = unavailable
export const importMermaid = unavailable
export const writeMermaidPages = unavailable
export const readLinkCard = unavailable
