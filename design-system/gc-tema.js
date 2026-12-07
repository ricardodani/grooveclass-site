/* GrooveClass — alternância de tema (papel/palco). Uso: <button data-gc-tema>…</button>.
   A página define o padrão com data-gc-tema-padrao no <html> ("palco" nas ferramentas). */
(function(){
  var root=document.documentElement, KEY='gc-theme';
  var padrao=root.getAttribute('data-gc-tema-padrao')||(matchMedia('(prefers-color-scheme: dark)').matches?'palco':'papel');
  var salvo=null; try{salvo=localStorage.getItem(KEY)}catch(e){}
  function aplicar(t){root.setAttribute('data-theme',t);document.querySelectorAll('[data-gc-tema]').forEach(function(b){b.textContent='Tema: '+t;b.setAttribute('aria-pressed',String(t==='palco'))});}
  aplicar(salvo||padrao);
  document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('[data-gc-tema]');if(!b)return;var t=root.getAttribute('data-theme')==='palco'?'papel':'palco';aplicar(t);try{localStorage.setItem(KEY,t)}catch(err){}});
  document.addEventListener('DOMContentLoaded',function(){aplicar(root.getAttribute('data-theme'))});
})();
