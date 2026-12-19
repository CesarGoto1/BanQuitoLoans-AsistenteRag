param(
    
    [ValidateSet('Simular', 'Ejecutar', 'Reanudar')][string]$Modo = 'Simular',
    
    [ValidateSet('Corto', 'Productos', 'Completo')][string]$Lote = 'Completo',
    
    [string]$Directorio = $env:RAG_CORPUS_DIR

)
. "$PSScriptRoot/common.ps1"
$arguments = @((Join-Path $PSScriptRoot 'importar_corpus.py'), '--mode', $Modo, '--batch', $Lote)
if ($Directorio) {
    $arguments += @('--corpus', $Directorio)
}
& python @arguments
if ($LASTEXITCODE) {
    throw 'La ingesta no terminó. Revise reports/grupo-b y reanude el mismo lote.'
}
