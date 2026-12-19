param([ValidateSet('normal', 'sin-ollama', 'sin-generador', 'sin-base')][string]$Modo = 'normal')
. "$PSScriptRoot/common.ps1"
$record = Join-Path $RagRoot '.runtime/ciclo.json'
if (Test-Path $record) {
    & python (Join-Path $PSScriptRoot 'detener_proceso.py') $record
    if ($LASTEXITCODE) {
        throw 'No se pudo detener el proceso auxiliar verificado.' 
    }
}
$env:RAG_HTTP_PORT = '8113'
$env:RAG_DB_NAME = 'banquito_rag_ciclo_grupob'
$env:RAG_STORAGE = Join-Path $RagRoot 'data/ciclo-grupob/originales'
$env:OLLAMA_BASE_URL = if ($Modo -eq 'sin-ollama') {
    'http://127.0.0.1:11439' 
}
else {
    'http://127.0.0.1:11434' 
}
if ($Modo -eq 'sin-generador') {
    $env:OLLAMA_CHAT_MODEL = 'modelo-ausente-prueba-local' 
}
if ($Modo -eq 'sin-base') {
    $env:RAG_DB_PORT = '55434' 
}
$jar = Join-Path $RagRoot '.runtime/app/ciclo.jar'
Copy-Item -LiteralPath (Join-Path $RagRoot 'backend/target/asistente-rag-1.0.0.jar') -Destination $jar -Force
$arguments = @('-Xmx512m', '-jar', ('"' + $jar + '"'), '--spring.datasource.hikari.connection-timeout=1500')
$process = Start-Process -FilePath (Get-Command java).Source -ArgumentList $arguments -WorkingDirectory $RagRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $RagRoot '.runtime/ciclo.log') -RedirectStandardError (Join-Path $RagRoot '.runtime/ciclo.err.log')
@{Pid       = $process.Id
    Started = $process.StartTime.ToUniversalTime().ToString('o')
    Root    = $RagRoot
} | ConvertTo-Json | Set-Content $record
if ($Modo -ne 'sin-base') {
    Wait-RagUrl 'http://127.0.0.1:8113/api/rag/estado' 
}
Write-Host "Instancia auxiliar: $Modo"
