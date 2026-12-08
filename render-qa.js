/* Local renderer QA: no fetch, models, search, or uploads. */
window.addEventListener('DOMContentLoaded', async function () {
  'use strict';
  var library = window.PROBLEM_LIBRARY;
  var report = {version:'checked-library-render-qa-v1', started_at_utc:new Date().toISOString(),
    source_manifest_sha256:library && library.source_manifest_sha256,
    expected_count:library && library.count, render_available:!!(window.OptRender && window.OptRender.render),
    asset_sha256:window.LIBRARY_RENDER_QA_ASSETS || {},completed:false, rows:[]};
  var status = document.getElementById('qa-status');
  var output = document.getElementById('qa-result');
  var target = document.getElementById('qa-target');
  function save() { window.LIBRARY_RENDER_QA = report; output.textContent = JSON.stringify(report); }
  async function reportLocal() {
    var nonce=new URLSearchParams(window.location.search).get('qa_nonce');
    if (!nonce) return;
    var response=await fetch('/__render_qa_report/'+encodeURIComponent(nonce), {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(report)});
    if (!response.ok) throw new Error('Local QA report was not accepted');
  }
  save();
  if (!report.render_available || !library || !Array.isArray(library.problems)) {
    report.error='Local library or renderer unavailable'; save(); status.textContent='检查未完成';
    await reportLocal(); return;
  }
  for (var i=0; i<library.problems.length; i++) {
    var p=library.problems[i], started=performance.now(), row={id:p.id,statement_sha256:p.statement_sha256};
    try {
      var result=await window.OptRender.render(target,p.statement_md);
      row.math_count=Number(result && result.mathCount || 0);
      row.math_errors=Number(result && result.mathErrors || 0);
      row.error=result && result.error ? String(result.error) : null;
      row.rendered_svg_count=target.querySelectorAll('svg').length;
      var formulas=Array.from(target.querySelectorAll('[data-tex-source]')).map(function(el){return el.dataset.texSource;});
      var digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(formulas)));
      row.formula_source_sha256=Array.from(new Uint8Array(digest)).map(function(b){return b.toString(16).padStart(2,'0');}).join('');
      row.statement_nonempty=target.textContent.trim().length>0;
    } catch (error) { row.error=String(error); }
    row.elapsed_ms=Math.round(performance.now()-started); report.rows.push(row);
    status.textContent='已检查 '+report.rows.length+' / '+library.count+' 道';
    save();
    if (window.MathJax && window.MathJax.typesetClear) window.MathJax.typesetClear([target]);
    target.replaceChildren();
    await new Promise(function(resolve){ requestAnimationFrame(resolve); });
  }
  report.completed=true; report.completed_at_utc=new Date().toISOString();
  report.problem_count=report.rows.length;
  report.error_count=report.rows.filter(function(r){return r.error || r.math_errors || !r.statement_nonempty;}).length;
  save(); document.documentElement.dataset.qaComplete='true';
  status.textContent='全部完成：'+report.problem_count+' 道，'+report.error_count+' 道需查看排版问题。';
  await reportLocal();
});
