/**
 * tiempoPenado.js - Auditoría de Tiempo Penado (Cláusula 57 CCT PEMEX)
 * Compatible con Node.js (Termux) y Navegador Web (ControlTE)
 */

(function (root, factory) {
    if (typeof exports === 'object' && typeof module !== 'undefined') {
        module.exports = factory();
    } else {
        root.tiempoPenado = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const fmtMoney = (n) => '$' + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    
// 1. Función principal de cálculo histórico
    function auditarTiempoPenado(datos, fechaCorte) {
        const FECHA_CORTE_DEFAULT = '2025-06-01';
        const fechaLimite = new Date((fechaCorte || FECHA_CORTE_DEFAULT) + 'T00:00:00');

        let semanasEvaluadas = 0;
        let horasTotalesTE = 0;
        let totalPagadoPemex1190 = 0;
        let totalCalculadoCCT193 = 0;
        let totalDiferenciaAdeudo = 0;
        const desglose = [];

        let listaSemanas = [];
        if (Array.isArray(datos)) {
            listaSemanas = datos;
        } else if (datos && typeof datos === 'object') {
            const keys = Object.keys(datos).filter(k => k.startsWith('s')).map(k => parseInt(k.slice(1), 10)).sort((a, b) => a - b);
            listaSemanas = keys.map(k => Object.assign({ numSemana: k }, datos['s' + k]));
        }
        
        listaSemanas.forEach(sd => {
                    if (!sd) return;
                    let fechaFin = null;
                    if (sd.dias && sd.dias.length > 0) {
                        const ultDia = sd.dias[sd.dias.length - 1];
                        if (ultDia && ultDia.fecha) fechaFin = new Date(ultDia.fecha + 'T23:59:59');
                    } else if (sd.fechaFin) {
                        fechaFin = new Date(sd.fechaFin + 'T23:59:59');
                    }
        
                    if (fechaFin && fechaFin < fechaLimite) return;
        
                    let totalHoras = 0, penRecibo = 0, penCCT = 0;
        
                    if (sd.dias && Array.isArray(sd.dias)) {
                        sd.dias.forEach(d => {
                            totalHoras += Number(d.horas || 0);
                            if (typeof d.penRecibo === 'number') penRecibo += d.penRecibo;
                            if (typeof d.penCCT === 'number') penCCT += d.penCCT;
                        });
                        }
                         else {
                                        totalHoras = Number(sd.totalHoras || sd.horas || 0);
                                    }
                        
                                    if (sd.monto1190Pagado !== undefined) penRecibo = Number(sd.monto1190Pagado);
                                    if (sd.monto1190CCT !== undefined) penCCT = Number(sd.monto1190CCT);
                        
                                    const diferencia = Math.max(0, Math.round((penCCT - penRecibo) * 100) / 100);
                        
                                    semanasEvaluadas++;
                                    horasTotalesTE += totalHoras;
                                    totalPagadoPemex1190 += penRecibo;
                                    totalCalculadoCCT193 += penCCT;
                                    totalDiferenciaAdeudo += diferencia;
                        
                                    desglose.push({
                                        semana: sd.numSemana || sd.semana || '?',

                                        fechaInicio: (sd.dias && sd.dias[0] && sd.dias[0].fecha) ? sd.dias[0].fecha : (sd.fechaInicio || '—'),
                                                        fechaFin: (sd.dias && sd.dias[6] && sd.dias[6].fecha) ? sd.dias[6].fecha : (sd.fechaFin || '—'),
                                                        catorcenacatorcena: sd.catorcena || null,
                                                        horasTE: totalHoras,
                                                        pagadoPemex1190: penRecibo,
                                                        calculadoCCT193: penCCT,
                                                        diferenciaAdeudo: diferencia,
                                                        pagado: Boolean(sd.pagado)
                                                    });
                                                });
                                        
                                                return {
                                                    periodo: 'Junio 2025 - Presente',
                                                    semanasEvaluadas,
                                                    horasTotalesTE,
                                                    totalPagadoPemex1190: Math.round(totalPagadoPemex1190 * 100) / 100,
                                                    totalCalculadoCCT193: Math.round(totalCalculadoCCT193 * 100) / 100,
                                                    totalDiferenciaAdeudo: Math.round(totalDiferenciaAdeudo * 100) / 100,
                                                    desglose
                                                };
                                            }

 // 2. Lector automático de PDFs adjuntos (pdf.js)
async function procesarPDFsAuditoria(input) {
    if (!input || !input.files || input.files.length === 0) return;

    if (typeof window.extraerLineasPDF !== 'function' ||
        typeof window.parsearConceptosPDF !== 'function' ||
        typeof window.extraerFechaExpedidoPDF !== 'function') {
        alert('⚠️ El lector del Cotejador no está disponible. Recarga la app.');
        return;
    }

    const nivel = parseInt(localStorage.getItem('cte_nivel') || 21);

    for (const archivo of Array.from(input.files)) {
        try {
            const lineas = await window.extraerLineasPDF(archivo);
            const encontrados = window.parsearConceptosPDF(lineas);
            const fechaISO = window.extraerFechaExpedidoPDF(lineas) || '';
            const catorcena = window.extraerCatorcenaPDF(lineas) || null;
            const textoCompleto = lineas.join('\n');

            const mRec = textoCompleto.match(/NUMERO\s+DE\s+RECIBO[\s\S]{0,60}?(\d{5,8})/i);
            const recibo = mRec ? mRec[1] : archivo.name.replace(/\.pdf$/i, '');

            // Extraer salario tabulado y renta casa directamente del recibo.
            // Fila "ASCENSO 264.19 0.00 158.51 111.59 0.00 534.29":
            // 1er número = salario tabulado, 4° número = renta casa (ARC).
            const mSal = textoCompleto.match(/ASCENSO\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})/i);
            let salario, arc;
            if (mSal) {
                salario = parseFloat(mSal[1].replace(/,/g, ''));
                arc     = parseFloat(mSal[4].replace(/,/g, ''));
            } else {
                const fechaCalc = fechaISO || new Date().toISOString().slice(0, 10);
                salario = window.TABv(nivel, fechaCalc);
                arc     = window.ARCv(nivel, fechaCalc);
                console.warn('procesarPDFsAuditoria: no se pudo extraer salario/ARC del PDF, usando tabulador por fecha');
            }

            const horaExtra = ((salario + salario * 0.60 + arc) / 8) * 2;
            const tasa      = (salario / 8) + horaExtra;

            const porRef = {};
            ['1130', '1140', '1180', '1190'].forEach(clave => {
                (encontrados[clave] || []).forEach(item => {
                    if (!porRef[item.fecha]) porRef[item.fecha] = {};
                    porRef[item.fecha][clave] = (porRef[item.fecha][clave] || 0) + item.monto;
                });
            });

            Object.keys(porRef).sort().forEach(ref => {
                const datosRef = porRef[ref];
                const m1130 = datosRef['1130'] || 0;
                const m1190 = datosRef['1190'] || 0;

                const horas  = horaExtra > 0 ? Math.round((m1130 / horaExtra) * 100) / 100 : 0;
                // Línea corregida (estimación conservadora por semana)
                 // Si la referencia es > 14 días, asume 2 semanas y divide el cálculo.
                 // Si es solo 1 semana, hace el cálculo normal.
                 const numSemanas = 1; // Si sabemos que es 1 semana, es 1. Si agrupa más, aquí se ajustaría.
                 const penCCT = Math.round(Math.max(0, horas - 12) * tasa * 100) / 100; 

                window.agregarFilaRecibo({
                    cat:       catorcena ? String(catorcena).padStart(2, '0') : '',
                    recibo:    recibo,
                    ref:       ref,
                    fecha:     fechaISO,
                    horas:     horas,
                    pagado:    m1190,
                    calculado: penCCT
                });
            });
        } catch (err) {
            console.error('Error al procesar PDF:', archivo.name, err);
        }
    }
    input.value = '';
}

// 3. Función para inyectar la interfaz
    function inyectarInterfaz() {
        const tabsBar = document.querySelector('.tabs-bar');
        if (tabsBar && !document.getElementById('btn-tab-auditoria-penado')) {
            const btn = document.createElement('div');
            btn.id = 'btn-tab-auditoria-penado';
            btn.className = 'tab-btn solo-pago';
            btn.innerHTML = '⚖️ Auditoría T. Penado';
            btn.onclick = function() {
                if (typeof window.showTab === 'function') window.showTab('auditoria-penado');
                if (typeof window.actualizarTablaAuditoria === 'function') window.actualizarTablaAuditoria();
            };
            tabsBar.appendChild(btn);
        }
        const container = document.querySelector('.container');
                if (container && !document.getElementById('tab-auditoria-penado')) {
                    const pane = document.createElement('div');
                    pane.id = 'tab-auditoria-penado';
                    pane.className = 'tab-pane';
                    pane.innerHTML = `
                        <div class="instruccion" style="background:#fff3f2; border-color:#f5c6c3; border-left-color:var(--red,#B52B27); color:var(--ink);">
                            <strong>⚖️ Reclamación de Tiempo Penado (Cláusula 157CCT / Art. 68 LFT)</strong><br>
                            Adjunta los PDFs de tus recibos de nómina o ingrésalos manualmente para generar el expediente probatorio de auditoría.
                        </div>
                        <div class="card" style="margin-bottom:16px;">
                                            <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
                                                <label style="background:#2b5c8f; color:#fff; padding:8px 14px; border-radius:6px; cursor:pointer; font-weight:bold; font-size:13px;">
                                                    📄 Adjuntar Recibo PDF
                                                    <input type="file" id="rec-pdf-auditoria" accept=".pdf" multiple style="display:none;" onchange="procesarPDFsAuditoria(this)">
                                                </label>
                                                <button class="btn-calc" onclick="agregarFilaRecibo()" style="background:var(--accent,#1b4d3e); color:#fff; border:none; padding:8px 14px; border-radius:6px; cursor:pointer;">
                                                    ➕ Captura Manual
                                                    </button>
                                                                            <button class="btn-calc" onclick="generarPDFAuditoria()" style="background:#B52B27; color:#fff; border:none; padding:8px 14px; border-radius:6px; cursor:pointer; font-weight:bold;">
                                                                                📥 Descargar Informe PDF
                                                                            </button>
                                                                            <button class="btn-calc" onclick="copiarReporteAuditoria()" style="background:var(--green,#2a6e3f); color:#fff; border:none; padding:8px 14px; border-radius:6px; cursor:pointer;">
                                                                                📋 Copiar en Markdown
                                                                            </button>
                                                                        </div>
                                                                    </div>
                        <div class="decode-grid" style="background:#fff; border:1.5px solid var(--rule); border-radius:10px; margin-bottom:20px;">
                                            <div class="dcard"><div class="dcard-lbl">Recibos Auditados</div><div class="dcard-val" id="rec-total-semanas">0</div></div>
                                            <div class="dcard"><div class="dcard-lbl">Horas TE</div><div class="dcard-val" id="rec-total-horas">0</div></div>
                                            <div class="dcard"><div class="dcard-lbl">1190 Pagado PEMEX</div><div class="dcard-val" id="rec-pagado-pemex">$0.00</div></div>
                                            <div class="dcard gold"><div class="dcard-lbl">1190 Según Cl. 57</div><div class="dcard-val" id="rec-calculado-cct">$0.00</div></div>
                                            <div class="dcard green" style="border-right:none; background:#e6f5ec;"><div class="dcard-lbl" style="color:var(--green);">DÉFICIT TOTAL RECLAMABLE</div><div class="dcard-val" id="rec-diferencia-total" style="color:var(--green); font-weight:bold;">$0.00</div></div>
                                        </div>

                        <div class="tbl-wrap" style="background:#fff; border:1.5px solid var(--rule); border-radius:10px; overflow-x:auto;">
                                            <table style="width:100%; border-collapse:collapse;" id="tabla-recibos-penado">
                                                <thead>
                                                    <tr style="background:#f4f1ea; text-align:left;">
                                                        <th style="padding:10px; width:70px; color:#000000; font-weight:bold;">Cat.</th>
                                                        <th style="padding:10px; color:#000000; font-weight:bold;">No. Recibo (Prueba)</th>
                                                        <th style="padding:10px; width:110px; color:#000000; font-weight:bold;">Referencia</th>
                                                        <th style="padding:10px; width:110px; color:#000000; font-weight:bold;">Fecha</th>
                                                        <th style="padding:10px; width:90px; color:#000000; font-weight:bold;">Horas TE</th>
                                                        <th style="padding:10px; color:#000000; font-weight:bold;">1190 Pagado (PEMEX)</th>
                                                        <th style="padding:10px; color:#000000; font-weight:bold;">1190 CCT Cl. 57</th>
                                                        <th style="padding:10px; color:var(--red,#B52B27); font-weight:bold;">Adeudo ($)</th>
                                                        <th style="padding:10px; width:50px; color:#000000; font-weight:bold;">Acción</th>
                                                        </tr>
                                                        </thead>
                                                        <tbody id="rec-penado-tbody"></tbody>
                                                        </table>
                                                        </div>
                                                        `;
                   container.appendChild(pane);
                   if (typeof window.agregarFilaRecibo === 'function') window.agregarFilaRecibo();
                   }
                    }

    
// 4. Agregar fila editable de recibo
    function agregarFilaRecibo(datosDefault) {
        const tbody = document.getElementById('rec-penado-tbody');
        if (!tbody) return;

        const d = datosDefault || {};
        const tr = document.createElement('tr');
        tr.style.borderBottom = '1px solid var(--rule)';
        tr.innerHTML = `
            <td style="padding:6px;"><input type="text" class="rec-cat" value="${d.cat || ''}" placeholder="04" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()"></td>
            <td style="padding:6px;"><input type="text" class="rec-num" value="${d.recibo || ''}" placeholder="033780" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()"></td>
            <td style="padding:6px;"><input type="text" class="rec-ref" value="${d.ref || ''}" placeholder="20260323" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()"></td>
            <td style="padding:6px;"><input type="text" class="rec-fecha" value="${d.fecha || ''}" placeholder="2026-04-24" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()"></td>
            <td style="padding:6px;"><input type="number" step="0.01" class="rec-hrs" value="${d.horas !== undefined ? d.horas : ''}" placeholder="18" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()"></td>
            <td style="padding:6px;"><input type="number" step="0.01" class="rec-pagado" value="${d.pagado !== undefined ? d.pagado : ''}" placeholder="34.51" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()"></td>
            <td style="padding:6px;"><input type="number" step="0.01" class="rec-cct" value="${d.calculado !== undefined ? d.calculado : ''}" placeholder="1044.55" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()"></td>
            <td style="padding:10px; font-weight:bold; color:var(--red,#B52B27);" class="cell-adeudo">$0.00</td>
            <td style="padding:6px; text-align:center;"><button onclick="this.closest('tr').remove(); actualizarTablaAuditoria();" style="background:#B52B27; color:#fff; border:none; padding:4px 8px; border-radius:4px; cursor:pointer;">X</button></td>
        `;
        tbody.appendChild(tr);
        actualizarTablaAuditoria();
    } 
// 5. ÚNICA función para calcular totales y generar informe Markdown
    function actualizarTablaAuditoria() {
        const tbody = document.getElementById('rec-penado-tbody');
        if (!tbody) return;

        const filas = tbody.querySelectorAll('tr');
        let acumRecibos = 0, acumHrs = 0, acumPagado = 0, acumCalculado = 0, acumDif = 0;
        const lineasTablaMarkdown = [];
        window._filasPDF = [];

        filas.forEach(tr => {
            const cat = tr.querySelector('.rec-cat')?.value.trim() || '—';
            const recibo = tr.querySelector('.rec-num')?.value.trim() || 'Pendiente';
            const ref = tr.querySelector('.rec-ref')?.value || '';
            const fecha = tr.querySelector('.rec-fecha')?.value || '';
            const hrs = parseFloat(tr.querySelector('.rec-hrs')?.value) || 0;
            const pagado = parseFloat(tr.querySelector('.rec-pagado')?.value) || 0;
            const calculado = parseFloat(tr.querySelector('.rec-cct')?.value) || 0;
            const diferencia = Math.max(0, Math.round((calculado - pagado) * 100) / 100);
            const cellAdeudo = tr.querySelector('.cell-adeudo');
            if (cellAdeudo) cellAdeudo.textContent = `$${diferencia.toFixed(2)}`;

            if (hrs > 0 || pagado > 0 || calculado > 0 || recibo !== 'Pendiente') {
                acumRecibos++;
                acumHrs += hrs;
                acumPagado += pagado;
                acumCalculado += calculado;
                acumDif += diferencia;

                lineasTablaMarkdown.push(`| ${cat} | ${recibo} | ${ref || '—'} | ${fecha || '—'} | ${hrs} hrs | $${pagado.toFixed(2)} | $${calculado.toFixed(2)} | **$${diferencia.toFixed(2)}** |`);
                window._filasPDF.push({ cat, recibo, ref, fecha, hrs, pagado, calculado, diferencia

                            });
                            
            }
        });

        const elemSemanas = document.getElementById('rec-total-semanas');
        const elemHoras = document.getElementById('rec-total-horas');
        const elemPagado = document.getElementById('rec-pagado-pemex');
        const elemCalculado = document.getElementById('rec-calculado-cct');
        const elemDiferencia = document.getElementById('rec-diferencia-total');

        if (elemSemanas) elemSemanas.textContent = acumRecibos;
        if (elemHoras) elemHoras.textContent = acumHrs;
        if (elemPagado) elemPagado.textContent = `$${acumPagado.toFixed(2)}`;
        if (elemCalculado) elemCalculado.textContent = `$${acumCalculado.toFixed(2)}`;
        if (elemDiferencia) elemDiferencia.textContent = `$${acumDif.toFixed(2)}`;

        window._reporteDemanda516Texto = `# INFORME DE AUDITORÍA DE TIEMPO PENADO (CLÁUSULA 57 CCT / ART. 68 LFT)\n\n` +
            `**RESUMEN DE AUDITORÍA PROBATORIA**\n` +
            `- **Recibos Auditados:** ${acumRecibos}\n` +
            `- **Horas Extra Totales:** ${acumHrs} hrs\n` +
            `- **Total Pagado por PEMEX (Clave 1190):** $${acumPagado.toFixed(2)}\n` +
            `- **Total Según Cláusula 57 CCT:** $${acumCalculado.toFixed(2)}\n` +
            `- **DÉFICIT TOTAL RECLAMABLE:** $${acumDif.toFixed(2)}\n\n` +
            `### DESGLOSE AUDITABLE POR RECIBO DE NÓMINA\n\n` +        
            `| Catorcena | No. Recibo | Referencia | Fecha | Horas TE | 1190 Pagado PEMEX | 1190 CCT Cl. 57 | Adeudo Reclamable |\n` +
            `| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |\n` +
             lineasTablaMarkdown.join('\n');
    }

// 6. Generar e imprimir documento PDF
    function generarPDFAuditoria() {
        const filas = window._filasPDF || [];
        if (filas.length === 0) {
            alert('⚠️ No hay recibos capturados para generar el PDF.');
            return;
        }

        const win = window.open('', '_blank');
        const totalPag = document.getElementById('rec-pagado-pemex')?.textContent || '$0.00';
        const totalCCT = document.getElementById('rec-calculado-cct')?.textContent || '$0.00';
        const totalAdeudo = document.getElementById('rec-diferencia-total')?.textContent || '$0.00';
        const totalHrs = document.getElementById('rec-total-horas')?.textContent || '0';

        let filasHTML = '';
        filas.forEach(f => {
            filasHTML += `
                <tr>
                    <td style="text-align:center;">Cat. ${f.cat}</td>
                    <td>${f.recibo}</td>
                    <td style="text-align:center;">${f.ref || '—'}</td>
                    <td style="text-align:center;">${f.fecha || '—'}</td>
                    <td style="text-align:center;">${f.hrs} hrs</td>
                    <td style="text-align:right;">$${f.pagado.toFixed(2)}</td>
                    <td style="text-align:right; color:#8a6d3b;">$${f.calculado.toFixed(2)}</td>
                    <td style="text-align:right; font-weight:bold; color:#B52B27;">$${f.diferencia.toFixed(2)}</td>
                </tr>
            `;
        });

            win.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>Auditoría Cláusula 57 CCT - Expediente de Reclamación</title>
                <style>
                    body { font-family: Arial, sans-serif; margin: 30px; color: #222; font-size: 12px; }
                    h1 { color: #B52B27; border-bottom: 2px solid #B52B27; padding-bottom: 6px; font-size: 16px; margin-bottom: 4px; }
                    .sub { color: #555; font-size: 11px; margin-bottom: 20px; }
                    .box-resumen { background: #f8f9fa; border: 1.5px solid #ccc; border-radius: 6px; padding: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; }
                    .box-item { text-align: center; }
                    .box-lbl { font-size: 10px; color: #666; text-transform: uppercase; font-weight: bold; }
                    .box-val { font-size: 14px; font-weight: bold; margin-top: 4px; }
                    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
                    th, td { border: 1px solid #ddd; padding: 8px; font-size: 11px; }
                    th { background: #f4f1ea; color: #000; font-weight: bold; text-align: left; }
                    .footer { margin-top: 30px; font-size: 10px; color: #777; text-align: center; border-top: 1px dashed #ccc; padding-top: 10px; }
                </style>
            </head>
            <body>
                <h1>⚖️ EXPEDIENTE DE AUDITORÍA: TIEMPO PENADO (CLÁUSULA  57 CCT / ART. 68 LFT)</h1>
                <div class="sub">Documento oficial de conciliación probatoria para Unidad de Responsabilidades / Representación Legal PEMEX</div>
                
                <div class="box-resumen">
                    <div class="box-item"><div class="box-lbl">Recibos Auditados</div><div class="box-val">${filas.length}</div></div>
                    <div class="box-item"><div class="box-lbl">Horas TE Totales</div><div class="box-val">${totalHrs} hrs</div></div>
                    <div class="box-item"><div class="box-lbl">1190 Pagado PEMEX</div><div class="box-val">${totalPag}</div></div>
                    <div class="box-item"><div class="box-lbl">1190 Según Cl. 57</div><div class="box-val" style="color:#8a6d3b;">${totalCCT}</div></div>
                    <div class="box-item"><div class="box-lbl">DÉFICIT TOTAL RECLAMABLE</div><div class="box-val" style="color:#B52B27;">${totalAdeudo}</div></div>
                </div>

                <table>
                    <thead>
                        <tr>
                            <th style="width:70px; text-align:center;">Catorcena</th>
                            <th>No. Recibo (Prueba Documental)</th>
                            <th style="width:90px; text-align:center;">Referencia</th>
                            <th style="width:90px; text-align:center;">Fecha</th>
                            <th style="width:80px; text-align:center;">Horas TE</th>
                            <th style="text-align:right;">1190 Pagado PEMEX</th>
                            <th style="text-align:right;">1190 CCT Cl. 57</th>
                            <th style="text-align:right; color:#B52B27;">Adeudo Reclamable ($)</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filasHTML}
                    </tbody>
                </table>

            <div class="footer">Generado automáticamente por ControlTE — Módulo de Auditoría Jurídico-Laboral</div>
            </body>
            </html>
        `);
        win.document.close();
        setTimeout(() => win.print(), 300);
    }

    function copiarReporteAuditoria() {
        const texto = window._reporteDemanda516Texto || 'Sin datos.';
        navigator.clipboard.writeText(texto).then(() => alert('✅ Reporte copiado en formato Markdown.')).catch(() => alert(texto));
    }

// 7. Exposición global
    if (typeof window !== 'undefined') {
        window.actualizarTablaAuditoria = actualizarTablaAuditoria;
        window.copiarReporteAuditoria = copiarReporteAuditoria;
        window.agregarFilaRecibo = agregarFilaRecibo;
        window.generarPDFAuditoria = generarPDFAuditoria;
        window.procesarPDFsAuditoria = procesarPDFsAuditoria;

        if (document.readyState === 'complete' || document.readyState === 'interactive') {
            setTimeout(inyectarInterfaz, 400);
        } else {
            document.addEventListener('DOMContentLoaded', () => setTimeout(inyectarInterfaz, 400));
        }
    }

return {
        auditarTiempoPenado: auditarTiempoPenado,
        inyectarInterfaz: inyectarInterfaz,
        procesarPDFsAuditoria: procesarPDFsAuditoria
    };
}));
