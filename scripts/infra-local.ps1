. "$PSScriptRoot/common.ps1"
$runtime = Join-Path $RagRoot '.runtime'
if (!(Test-RagPort $env:RAG_DB_PORT)) {
    $postgres = Join-Path $runtime 'postgres/bin/postgres.exe'
    $data = Join-Path $runtime 'pg-grupo-b'
    if (!(Test-Path (Join-Path $data 'PG_VERSION'))) {
        throw 'Falta el clúster privado de evaluación. Consulte docs/pruebas-grupo-b.md.'
    }
    $process = Start-Process `
        -FilePath $postgres `
        -ArgumentList @('-D', ('"' + $data + '"'), '-h', '127.0.0.1', '-p', $env:RAG_DB_PORT, '-c', 'shared_buffers=128MB') `
        -WindowStyle Hidden `
        -PassThru `
        -RedirectStandardOutput (Join-Path $runtime 'pg.stdout.log') `
        -RedirectStandardError (Join-Path $runtime 'pg.stderr.log')
    $process.Id | Set-Content (Join-Path $runtime 'pg-owned.pid')
    $deadline = (Get-Date).AddSeconds(30)
    while (!(Test-RagPort $env:RAG_DB_PORT)) {
        if ((Get-Date) -gt $deadline) {
            throw 'PostgreSQL no respondió. Revise .runtime/pg.stderr.log.' 
        }
        Start-Sleep -Milliseconds 500
    }
}
if (!(Test-RagPort 11434)) {
    $env:OLLAMA_MODELS = Join-Path $runtime 'ollama-models'
    $env:OLLAMA_HOST = '127.0.0.1:11434'
    $env:OLLAMA_NO_CLOUD = '1'
    $env:OLLAMA_NUM_PARALLEL = '1'
    $env:OLLAMA_MAX_LOADED_MODELS = '1'
    $ollama = Join-Path $runtime 'ollama/ollama.exe'
    $process = Start-Process `
        -FilePath $ollama `
        -ArgumentList 'serve' `
        -WindowStyle Hidden `
        -PassThru `
        -RedirectStandardOutput (Join-Path $runtime 'ollama.log') `
        -RedirectStandardError (Join-Path $runtime 'ollama.err.log')
    $process.Id | Set-Content (Join-Path $runtime 'ollama-owned.pid')
    Wait-RagUrl 'http://127.0.0.1:11434/api/version'
}
Write-Host 'Servicios privados disponibles. Los datos se conservan entre arranques.'
