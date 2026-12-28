import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Socket } from 'node:net'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { layoutFields, taskFields, undoFields, widgetFields } from './model'
import type { Workspace } from './workspace'

export function protocolInput() {
  // Take the inherited pipe before Chromium replaces the standard input handle.
  return process.stdin.fd === undefined
    ? new Socket({ fd: 0, readable: true, writable: false })
    : process.stdin
}

export async function serve(
  ws: Workspace,
  readOnly: boolean,
  version: string,
  finish: () => void,
  input: ReturnType<typeof protocolInput>,
) {
  const server = new McpServer({ name: 'MoriTiles', version })
  const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
  server.registerTool(
    'layout_read',
    {
      description:
        'Read display topology and card positions, excluding tasks. Home and target are work-area relative DIP; measured is global pixels. A false live flag means saved state only.',
      annotations: { readOnlyHint: true },
    },
    () => {
      const { widgets, displays, topology, version, live } = ws.read()
      return result({ version, topology, live, widgets, displays })
    },
  )
  if (!readOnly) {
    server.registerTool(
      'desktop_read',
      {
        description: 'Read all projects, tasks, local today view, and current undo target.',
        annotations: { readOnlyHint: true },
      },
      () => result(ws.read()),
    )
    server.registerTool(
      'widget_put',
      {
        description:
          'Create a project, today or clock card with a stable id. Project cards create their project if needed. Omitted fields are retained. Remove only detaches the card.',
        inputSchema: widgetFields,
      },
      (args) => result(ws.widget(args)),
    )
    server.registerTool(
      'task_put',
      {
        description:
          'Upsert by projectId and id. Dates use local YYYY-MM-DD and time HH:mm. Use null to clear. Omitted values stay unchanged.',
        inputSchema: taskFields,
      },
      (args) => result(ws.task(args)),
    )
    server.registerTool(
      'layout_apply',
      {
        description:
          'Preview work-area DIP moves. Resubmit the same moves with commit=true, expectedVersion and topology from the preview to commit atomically.',
        inputSchema: layoutFields,
      },
      (args) => result(ws.apply(args)),
    )
    server.registerTool(
      'desktop_undo',
      {
        description: 'Undo only the named latest change, with an exact data version.',
        inputSchema: undoFields,
      },
      (args) => result(ws.undo(args)),
    )
  }
  server.server.onclose = finish
  // The Windows GUI runtime may supply a dummy stdin despite an inherited pipe.
  await server.connect(new StdioServerTransport(input, process.stdout))
  input.once('end', finish)
}
