export interface WebServerOptions { dbPath?: string; port?: number; staticDir?: string; }
export interface WebServer {
  server: import('node:http').Server;
  store: import('@prompttrace/core').TraceStore;
  listen(port?: number): Promise<void>;
  close(): void;
}
export function createWebServer(opts?: WebServerOptions): WebServer;
