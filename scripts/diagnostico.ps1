. "$PSScriptRoot/common.ps1"
Import-RagEnvironment
foreach ($name in @('java', 'node', 'npm.cmd', 'docker', 'ollama')) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if (!$cmd -and $name -eq 'ollama') {
        $portable = Join-Path $script:RagRoot '.runtime/ollama/ollama.exe'
        if (Test-Path -LiteralPath $portable) {
            $cmd = Get-Command $portable
        }
    }
    [pscustomobject]@{
        Herramienta = $name
        Disponible  = [bool]$cmd
        Ruta        = $cmd.Source
    }
}
Get-CimInstance Win32_ComputerSystem | Select-Object TotalPhysicalMemory
Get-CimInstance Win32_Processor | Select-Object Name
Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM
foreach ($port in @($env:RAG_HTTP_PORT, $env:RAG_WEB_PORT, $env:RAG_DB_PORT, 11434)) {
    [pscustomobject]@{
        Puerto  = $port
        Ocupado = (Test-RagPort $port)
    }
}
try {
    Invoke-RestMethod "$env:OLLAMA_BASE_URL/api/tags" -TimeoutSec 3 | ConvertTo-Json -Depth 8
}
catch {
    Write-Host "Ollama no disponible. Inicie los servicios locales; los modelos configurados son $env:OLLAMA_EMBEDDING_MODEL y $env:OLLAMA_CHAT_MODEL."
}
