. "$PSScriptRoot/common.ps1"
Open-RagSession -Cliente
$r = Invoke-RagJson '/consultas' 'POST' @{
    pregunta  = '¿Cuál es el monto máximo del préstamo?'
    solicitud = [guid]::NewGuid().ToString()
}
if ($r.estado -ne 'RESPONDIDA' -or !$r.fuentes.Count -or $r.respuesta -notmatch '30[.,]000') {
    throw 'No se verificó respuesta con cita al monto del corpus base.'
}
foreach ($f in $r.fuentes) {
    Invoke-RagJson "/fuentes/$($f.id)" | Out-Null
}
$r | ConvertTo-Json -Depth 8
try {
    Invoke-RagJson '/documentos' | Out-Null
    throw 'Fallo: cliente pudo acceder a administración.'
}
catch {
    if ($_.Exception.Response.StatusCode.value__ -ne 403) {
        throw
    }
}
$tea = Invoke-RagJson '/consultas' 'POST' @{pregunta = '¿Cómo se distinguen la TEA máxima de referencia y la TEA de simulación?' }
if ($tea.estado -ne 'RESPONDIDA' -or $tea.respuesta -notmatch '16,77' -or $tea.respuesta -notmatch '15,50') {
    throw 'No se verificó distinción de TEA'
}
$absent = Invoke-RagJson '/consultas' 'POST' @{pregunta = '¿Cuál es mi saldo?' }
if ($absent.estado -ne 'FUERA_DE_ALCANCE' -or $absent.fuentes.Count) {
    throw 'No se verificó rechazo de consulta personal'
}
Write-Host 'Prueba HTTP real: monto y fuentes, permiso de cliente, TEA y rechazo verificados.'
