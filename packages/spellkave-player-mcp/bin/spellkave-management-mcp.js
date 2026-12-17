#!/usr/bin/env tsx
// Program reference: Local stdio server for signed-in management operations, separate from player tools.
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { createNodeOperationHost } from "@spellkave/tool-contracts/operation/node";
import { createManagementMcpServer } from "../src/tools.ts";

const server = await createManagementMcpServer(createNodeOperationHost(process.env, process.cwd()), process.env.SPELLKAVE_MANAGEMENT_PROFILE);
await server.connect(new StdioServerTransport());
