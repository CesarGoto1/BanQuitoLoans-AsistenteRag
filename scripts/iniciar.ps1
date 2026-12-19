param(
    [ValidateSet('demo', 'api', 'worker', 'web')][string]$Modo = 'demo', 
    [ValidateSet('referencia', 'limitado')][string]$Perfil = 'referencia', 
    [switch]$BaseNativa,
    [switch]$SinCompilar
)
. "$PSScriptRoot/common.ps1"
if ($Perfil -eq 'limitado') {
    $env:OLLAMA_CHAT_MODEL = 'qwen2.5:3b'
}
New-Item -ItemType Directory -Force (Join-Path $RagRoot '.runtime') | Out-Null

function Start-Owned([string]$Name, [string]$Executable, [string[]]$Arguments) {
    $state = Join-Path $RagRoot ".runtime/$Name.json"
    if (Test-Path $state) {
        throw "Ya existe un registro de $Name. Ejecute apagar.ps1 o revise el registro antes de continuar."
    }
    $p = Start-Process `
        -FilePath $Executable `
        -ArgumentList $Arguments `
        -WorkingDirectory $RagRoot `
        -WindowStyle Hidden `
        -PassThru `
        -RedirectStandardOutput (Join-Path $RagRoot ".runtime/$Name.log") `
        -RedirectStandardError (Join-Path $RagRoot ".runtime/$Name.err.log")
    @{
        Pid     = $p.Id
        Started = $p.StartTime.ToUniversalTime().ToString('o')
        Root    = $RagRoot
    } | ConvertTo-Json | Set-Content $state
}
if ($Modo -in @('demo', 'api', 'worker')) {
    Assert-RagCommand java
    if (!$BaseNativa) {
        Assert-RagCommand docker 
    }
    if ($Modo -ne 'worker' -and (Test-RagPort $env:RAG_HTTP_PORT)) {
        throw "Puerto HTTP $env:RAG_HTTP_PORT ocupado. No se detuvieron procesos. Cambie RAG_HTTP_PORT o revise su aplicación."
    }
    Push-Location $RagRoot
    try {
        if ($BaseNativa) {
            & (Join-Path $PSScriptRoot 'infra-local.ps1')
        }
        else {
            docker compose --env-file .env up -d --wait
        }
        if ($LASTEXITCODE) {
            throw 'No se pudo arrancar PostgreSQL. Revise Docker Desktop y RAG_DB_PORT.'
        }
    }
    finally {
        Pop-Location
    }
    if (!$SinCompilar) {
        Push-Location (Join-Path $RagRoot 'backend')
        try {
            & .\mvnw.cmd -q -DskipTests package
            if ($LASTEXITCODE) {
                throw 'Falló el build Java.'
            }
        }
        finally {
            Pop-Location
        }
    }
    $jar = Join-Path $RagRoot 'backend/target/asistente-rag-1.0.0.jar'
    if (!(Test-Path -LiteralPath $jar)) {
        throw 'No existe el JAR. Ejecute iniciar.ps1 sin -SinCompilar.'
    }
    $appPath = Join-Path $RagRoot ('.runtime/app/' + (Get-Date -Format 'yyyyMMddHHmmss') + '.jar')
    New-Item -ItemType Directory -Force (Split-Path $appPath) | Out-Null
    Copy-Item -LiteralPath $jar -Destination $appPath
    $jar = $appPath
    $args = @('-Xmx768m', '-jar', ('"' + $jar + '"'))
    if ($Modo -eq 'worker') {
        $args += '--spring.main.web-application-type=none'
        $args += '--rag.worker=true'
    }
    elseif ($Modo -eq 'api') {
        $args += '--rag.worker=false'
    }
    Start-Owned $Modo (Get-Command java).Source $args
    if ($Modo -ne 'worker') {
        Wait-RagUrl "http://127.0.0.1:$env:RAG_HTTP_PORT/api/rag/estado"
    }
}
if ($Modo -in @('demo', 'web')) {
    Assert-RagCommand node
    Assert-RagCommand npm.cmd
    if (Test-RagPort $env:RAG_WEB_PORT) {
        throw "Puerto web $env:RAG_WEB_PORT ocupado. Cambie RAG_WEB_PORT."
    }
    Push-Location (Join-Path $RagRoot 'frontend')
    try {
        npm.cmd ci
        if ($LASTEXITCODE) {
            throw 'Falló npm ci.'
        }
    }
    finally {
        Pop-Location
    }
    $vite = Join-Path $RagRoot 'frontend/node_modules/vite/bin/vite.js'
    $front = Join-Path $RagRoot 'frontend'
    Start-Owned 'web' (Get-Command node).Source @(('"' + $vite + '"'), ('"' + $front + '"'), '--config', ('"' + (Join-Path $front 'vite.config.js') + '"'))
    Wait-RagUrl "http://127.0.0.1:$env:RAG_WEB_PORT"
    Write-Host "Abra http://localhost:$env:RAG_WEB_PORT. Credenciales configuradas en .env. Modelo: $env:OLLAMA_CHAT_MODEL"
}
