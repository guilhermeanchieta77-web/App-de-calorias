// Ponte entre o app web e o Android (só existe no APK; não vai para o site).
// Faz funcionar no WebView o que o navegador fazia sozinho: compartilhar arquivos,
// baixar arquivos, imprimir/salvar PDF, copiar texto e cor da barra de status.
(function () {
  var B = window.XietazAndroid;
  if (!B) return;

  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { var s = String(r.result); resolve(s.slice(s.indexOf(",") + 1)); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(blob);
    });
  }

  // Compartilhar (backup, PDF): abre a folha de compartilhamento do Android
  navigator.canShare = function (data) { return !!data; };
  navigator.share = function (data) {
    data = data || {};
    var file = data.files && data.files[0];
    if (!file) {
      B.shareText(String(data.title || ""), [data.text, data.url].filter(Boolean).join("\n"));
      return Promise.resolve();
    }
    return toBase64(file).then(function (b64) {
      B.shareFile(file.name || "arquivo", file.type || "application/octet-stream", b64, String(data.text || ""));
    });
  };

  // Downloads por <a download href="blob:..."> vão para a pasta Downloads
  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var href = this.href || "";
    if (this.hasAttribute("download") && (href.indexOf("blob:") === 0 || href.indexOf("data:") === 0)) {
      var name = this.getAttribute("download") || "arquivo";
      fetch(href).then(function (r) { return r.blob(); }).then(function (blob) {
        return toBase64(blob).then(function (b64) { B.saveFile(name, blob.type || "application/octet-stream", b64); });
      }).catch(function () { B.toast("Não foi possível salvar o arquivo."); });
      return;
    }
    return origClick.apply(this, arguments);
  };

  // Imprimir / salvar como PDF pelo sistema do Android
  window.print = function () { B.print(document.title || "Xietaz Fit"); };

  // Copiar texto
  try {
    var clip = navigator.clipboard || {};
    clip.writeText = function (t) { B.copyText(String(t)); return Promise.resolve(); };
    if (!navigator.clipboard) Object.defineProperty(navigator, "clipboard", { value: clip });
  } catch (e) {}

  // Sem service worker no APK: os arquivos já estão dentro do app
  try {
    if (navigator.serviceWorker) navigator.serviceWorker.register = function () { return new Promise(function () {}); };
  } catch (e) {}

  // Cor das barras do sistema acompanha o tema claro/escuro do app
  function syncTheme() { B.setDark(document.documentElement.getAttribute("data-theme") === "dark"); }
  new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  document.addEventListener("DOMContentLoaded", syncTheme);

  // Confirma ao Android que o app abriu direito (se uma versão baixada não abrir, ele volta para a do APK)
  window.addEventListener("load", function () {
    setTimeout(function () {
      try { if (typeof appData === "object" && typeof renderToday === "function" && B.bootOk) B.bootOk(); } catch (e) {}
    }, 1500);
  });

  // Botão "voltar" do Android fecha a folha aberta antes de sair do app
  window.__xietazBack = function () {
    var open = document.querySelectorAll(".sheet-backdrop:not(.hidden)");
    if (open.length) {
      var el = open[open.length - 1];
      if (typeof window.closeSheet === "function" && el.id) window.closeSheet(el.id); else el.classList.add("hidden");
      return true;
    }
    return false;
  };
})();
