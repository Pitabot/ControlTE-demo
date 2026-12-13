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

    // ─── Tasa por hora y horas enteras ───────────────────────────────
    // Misma formula que calcDia en la app:
    //   horaTE    = ((salario + 0.60*salario + ARC) / 8) * 2
    //   tasaPenada = (salario / 8) + horaTE
    function tasasDe(salario, arc) {
        const horaTE = ((salario + salario * 0.60 + arc) / 8) * 2;
        return { horaTE: horaTE, tasa: (salario / 8) + horaTE };
    }

    // Busca en el tabulador historico (TABv/ARCv de ControlTE) el nivel cuya
    // tasa convierta el monto de 1130 en un numero ENTERO de horas.
    // Devuelve null si ningun nivel cuadra (el recibo mezcla dos niveles).
    function nivelQueCuadra(monto1130, fechaISO) {
        if (!(monto1130 > 0)) return null;
        if (typeof TABv !== 'function' || typeof ARCv !== 'function') return null;
        let mejor = null;
        for (let n = 8; n <= 35; n++) {
            const salario = TABv(n, fechaISO);
            const arc = ARCv(n, fechaISO);
            if (!(salario > 0)) continue;
            const t = tasasDe(salario, arc);
            if (!(t.horaTE > 0)) continue;
            const horas = monto1130 / t.horaTE;
            if (horas < 1) continue;
            const enteras = Math.round(horas);
            // Doble prueba: horas casi enteras Y el importe reconstruido
            // (horas x tasa) tiene que cuadrar al centavo con el del recibo.
            const errorHoras = Math.abs(horas - enteras);
            const errorImporte = Math.abs(enteras * t.horaTE - monto1130);
            if (errorHoras > 0.005 || errorImporte > 0.05) continue;
            if (!mejor || errorImporte < mejor.errorImporte - 1e-9) {
                mejor = { nivel: n, salario: salario, arc: arc, horaTE: t.horaTE, tasa: t.tasa,
                          error: errorHoras, errorImporte: errorImporte };
            }
        }
        return mejor;
    }

    // Decide con que tasa se convierte el monto 1130 en horas:
    //   1) el salario impreso en el recibo, si da horas enteras;
    //   2) el nivel del tabulador que de horas enteras;
    //   3) el salario del recibo tal cual (se usa, pero se marca).
    // Las horas que devuelve son SIEMPRE enteras.
    function resolverTasa(monto1130, fechaISO, salarioRecibo, arcRecibo) {
        // Horas SIEMPRE enteras: el recibo paga horas completas, nunca fracciones.
        const horasEnteras = (monto, horaTE) => (horaTE > 0) ? Math.round(monto / horaTE) : 0;

        const delRecibo = (salarioRecibo > 0) ? Object.assign({
            nivel: null, salario: salarioRecibo, arc: arcRecibo || 0, origen: 'recibo'
        }, tasasDe(salarioRecibo, arcRecibo || 0)) : null;

        if (delRecibo && delRecibo.horaTE > 0) {
            const exacto = monto1130 / delRecibo.horaTE;
            const horas = horasEnteras(monto1130, delRecibo.horaTE);
            if (Math.abs(exacto - horas) <= 0.005) {
                return Object.assign({}, delRecibo, { horas: horas, exacta: true });
            }
        }

        const delTab = nivelQueCuadra(monto1130, fechaISO);
        if (delTab) {
            return Object.assign({}, delTab, {
                origen: 'tabulador',
                horas: horasEnteras(monto1130, delTab.horaTE),
                exacta: true
            });
        }

        if (delRecibo && delRecibo.horaTE > 0) {
            return Object.assign({}, delRecibo, {
                horas: horasEnteras(monto1130, delRecibo.horaTE),
                exacta: false
            });
        }

        const nivelActual = parseInt(localStorage.getItem('cte_nivel') || '21', 10);
        const salario = (typeof TABv === 'function') ? TABv(nivelActual, fechaISO) : 0;
        const arc = (typeof ARCv === 'function') ? ARCv(nivelActual, fechaISO) : 0;
        if (!(salario > 0)) return { horas: 0, tasa: 0, exacta: false, origen: 'sin-tasa' };
        const t = tasasDe(salario, arc);
        return Object.assign({ nivel: nivelActual, salario: salario, arc: arc, origen: 'nivel-actual' }, t, {
            horas: horasEnteras(monto1130, t.horaTE),
            exacta: false
        });
    }

    // Numero de recibo: varios formatos; si no aparece, cadena vacia.
    // Antes se usaba el nombre del archivo PDF, que NO es el numero de recibo.
       // Numero de recibo. En el recibo real de PEMEX el encabezado va en
    // columnas y se parte en dos lineas ("... SEXO REGIMEN NUMERO DE" /
    // "... CONTRACTUAL RECIBO"), y el valor cae al final de la linea
    // siguiente, en la fila ASCENSO. Por eso el numero se ancla al FIN DE
    // LINEA: sin ancla, el primer grupo de 5-8 digitos es el de la RFC
    // (PIVE840816G1A) y devolveria 840816, que no es el numero de recibo.
    function extraerNumeroRecibo(texto) {
        const patrones = [
            // Encabezado partido en dos lineas; valor al final de su linea.
            /(?:N[UÚ]MERO|NUM\.?|NO\.?)\s+DE[\s\S]{0,200}?RECIBO[\s\S]{0,200}?(\d{5,8})\s*$/im,
            // Etiqueta y numero en la misma linea.
            /(?:N[UÚ]MERO|NUM\.?|NO\.?)\s+(?:DE\s+)?RECIBO\s*:?\s*(\d{5,8})/i,
            // Formato "RECIBO NO. 123456".
            /RECIBO\s+(?:NO\.?|N[UÚ]M\.?|N[UÚ]MERO)\s*:?\s*(\d{5,8})/i,
            // Respaldo: la fila ASCENSO trae salario, ARC y, al final, el recibo.
            /^ASCENSO\b[^\n]{0,160}?(\d{5,8})\s*$/im
        ];
        for (const re of patrones) {
            const m = texto.match(re);
            if (m) return m[1];
        }
        return '';
    }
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

            const refISO = (ref) => ref.length === 8
                ? `${ref.slice(0,4)}-${ref.slice(4,6)}-${ref.slice(6,8)}`
                : (fechaISO || '');

            Object.keys(porRef).sort().forEach(ref => {
                const datosRef = porRef[ref];
                const m1130 = datosRef['1130'] || 0;
                const m1190 = datosRef['1190'] || 0;

                // La tasa ya no se asume: se resuelve con el monto del recibo.
                const r = resolverTasa(m1130, refISO(ref), salario, arc);
                const horas = r.horas;
                const penCCT = Math.round(Math.max(0, horas - 12) * (r.tasa || 0) * 100) / 100;

                window.agregarFilaRecibo({
                    cat:       catorcena ? String(catorcena).padStart(2, '0') : '',
                    recibo:    recibo,
                    ref:       ref,
                    fecha:     fechaISO,
                    horas:     horas,
                    pagado:    m1190,
                    calculado: penCCT,
                    exacta:    r.exacta,
                    nivel:     r.nivel,
                    archivo:   archivo.name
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
                                                        <th style="padding:10px; color:#000000; font-weight:bold;">No. Recibo</th>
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
        const alerta = d.exacta === false;
        const tr = document.createElement('tr');
        tr.style.borderBottom = '1px solid var(--rule)';
        tr.dataset.exacta = alerta ? '0' : '1';
        if (d.archivo) tr.title = 'PDF: ' + d.archivo;
        tr.innerHTML = `
            <td style="padding:6px;"><input type="text" class="rec-cat" value="${d.cat || ''}" placeholder="04" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()"></td>
            <td style="padding:6px;"><input type="text" class="rec-num" value="${d.recibo || ''}" placeholder="033780" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()"></td>
            <td style="padding:6px;"><input type="text" class="rec-ref" value="${d.ref || ''}" placeholder="20260323" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()"></td>
            <td style="padding:6px;"><input type="text" class="rec-fecha" value="${d.fecha || ''}" placeholder="2026-04-24" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()"></td>
            <td style="padding:6px;"><input type="number" step="0.01" class="rec-hrs" value="${d.horas !== undefined ? d.horas : ''}" placeholder="18" style="width:100%; padding:4px;" oninput="actualizarTablaAuditoria()">${alerta ? ' <span title="El monto de 1130 no da un numero entero de horas con ningun nivel del tabulador: el recibo probablemente mezcla dos niveles en la misma semana. Revisa el nivel de esa catorcena." style="cursor:help;">⚠️</span>' : ''}</td>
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
            const exacta = tr.dataset.exacta !== '0';
            const cellAdeudo = tr.querySelector('.cell-adeudo');
            if (cellAdeudo) cellAdeudo.textContent = fmtMoney(diferencia);

            if (hrs > 0 || pagado > 0 || calculado > 0 || recibo !== 'Pendiente') {
                acumRecibos++;
                acumHrs += hrs;
                acumPagado += pagado;
                acumCalculado += calculado;
                acumDif += diferencia;

                lineasTablaMarkdown.push(`| ${cat} | ${recibo} | ${ref || '—'} | ${fecha || '—'} | ${hrs} hrs${exacta ? '' : ' ⚠'} | ${fmtMoney(pagado)} | ${fmtMoney(calculado)} | **${fmtMoney(diferencia)}** |`);
                window._filasPDF.push({ cat, recibo, ref, fecha, hrs, pagado, calculado, diferencia, exacta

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
        if (elemPagado) elemPagado.textContent = fmtMoney(acumPagado);
        if (elemCalculado) elemCalculado.textContent = fmtMoney(acumCalculado);
        if (elemDiferencia) elemDiferencia.textContent = fmtMoney(acumDif);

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
                    <td style="text-align:center;">${f.hrs} hrs${f.exacta === false ? ' ⚠' : ''}</td>
                    <td style="text-align:right;">${fmtMoney(f.pagado)}</td>
                    <td style="text-align:right; color:#8a6d3b;">${fmtMoney(f.calculado)}</td>
                    <td style="text-align:right; font-weight:bold; color:#B52B27;">${fmtMoney(f.diferencia)}</td>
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
                            <th>No. Recibo</th>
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
