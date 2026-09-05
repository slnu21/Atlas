using ProjectManager.Mcp;

// 본체는 McpEntry — MSIX 에서는 atlas-mcp 별칭으로 불린 Atlas-Cli.exe 도 같은 진입점을 쓴다.
return await McpEntry.RunAsync(args);
