$ErrorActionPreference = 'Stop'
$env:npm_config_cache = Join-Path $PSScriptRoot '../.runtime/npm-cache'
$env:PYTHONUTF8 = '1'
$env:PYTHONIOENCODING = 'utf-8'
$script:RagRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$privateNode = Join-Path $script:RagRoot '.runtime/node'
if (Test-Path -LiteralPath (Join-Path $privateNode 'node.exe')) {
    $env:Path = $privateNode + ';' + $env:Path
}
$privateNpm = Join-Path $script:RagRoot '.runtime/npm-cli/node_modules/.bin'
if (Test-Path -LiteralPath (Join-Path $privateNpm 'npm.cmd')) {
    $env:Path = $privateNpm + ';' + $env:Path
}

function Import-RagEnvironment {
    $file = Join-Path $script:RagRoot '.env'
    if (!(Test-Path -LiteralPath $file)) {
        Copy-Item -LiteralPath (Join-Path $script:RagRoot '.env.example') -Destination $file
    }
    foreach ($line in Get-Content -LiteralPath $file -Encoding UTF8) {
        if ($line -match '^\s*([A-Z][A-Z0-9_]*)=(.*)$') {
            $name = $matches[1]
            $value = $matches[2].Trim()
            if (![Environment]::GetEnvironmentVariable($name, 'Process')) {
                [Environment]::SetEnvironmentVariable($name, $value, 'Process')
            }
        }
    }
    if (!$env:RAG_STORAGE) {
        $env:RAG_STORAGE = Join-Path $script:RagRoot 'data/originales'
    }
}

function Assert-RagCommand([string]$Name) {
    if (!(Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "Falta $Name. Consulte README.md y ejecute scripts/diagnostico.ps1."
    }
}

function Wait-RagUrl([string]$Url, [int]$Seconds = 90) {
    $limit = (Get-Date).AddSeconds($Seconds)
    do {
        try {
            $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 4
            if ($r.StatusCode -eq 200) {
                return
            }
        }
        catch {
        }
        Start-Sleep -Milliseconds 500
    }while ((Get-Date) -lt $limit)
    throw "No respondió $Url. Revise .runtime/*.err.log."
}

function Test-RagPort([int]$Port) {
    $client = New-Object Net.Sockets.TcpClient
    try {
        $t = $client.ConnectAsync('127.0.0.1', $Port)
        return ($t.Wait(300) -and $client.Connected)
    }
    catch {
        return $false
    }
    finally {
        $client.Dispose()
    }
}

function Open-RagSession([switch]$Cliente) {
    $script:RagApi = "http://127.0.0.1:$env:RAG_HTTP_PORT/api/rag"
    $s = Invoke-RestMethod "$script:RagApi/sesiones" -SessionVariable RagWeb
    $script:RagWeb = $RagWeb
    $user = if ($Cliente) {
        $env:RAG_CLIENT_USER
    }
    else {
        $env:RAG_ANALYST_USER
    }
    $pass = if ($Cliente) {
        $env:RAG_CLIENT_PASSWORD
    }
    else {
        $env:RAG_ANALYST_PASSWORD
    }
    Invoke-RestMethod "$script:RagApi/sesiones" -Method Post -WebSession $script:RagWeb -Headers @{'X-CSRF-TOKEN' = $s.csrf } -ContentType 'application/json' -Body (@{
            usuario = $user
            clave   = $pass
        } | ConvertTo-Json) | Out-Null
    $s = Invoke-RestMethod "$script:RagApi/sesiones" -WebSession $script:RagWeb
    $script:RagHeaders = @{'X-CSRF-TOKEN' = $s.csrf }
}

function Invoke-RagJson([string]$Path, [string]$Method = 'GET', $Body = $null) {
    $args = @{
        Uri        = "$script:RagApi$Path"
        Method     = $Method
        WebSession = $script:RagWeb
        Headers    = $script:RagHeaders
        TimeoutSec = 450
    }
    if ($null -ne $Body) {
        $args.ContentType = 'application/json; charset=utf-8'
        $args.Body = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 30))
    }
    Invoke-RestMethod @args
}
Import-RagEnvironment
