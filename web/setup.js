document.addEventListener('DOMContentLoaded', function () {
  var currentStep = 1;
  var LANG_NAMES = { es: 'Español', de: 'Deutsch', en: 'English', fr: 'Français' };
  var LANG_ORDER = ['es', 'de', 'en', 'fr'];

  fetch('/api/setup/status')
    .then(function (r) { return r.json(); })
    .then(function (data) {
      if (data.configured) window.location.href = '/panel';
    })
    .catch(function () {});

  function getCheckedLangs() {
    var checked = [];
    document.querySelectorAll('input[name="site-lang"]:checked').forEach(function (cb) {
      checked.push(cb.value);
    });
    // Keep a stable display/order base (LANG_ORDER) filtered by checked.
    return LANG_ORDER.filter(function (code) { return checked.indexOf(code) !== -1; });
  }

  function refreshDefaultLanguageSelect() {
    var select = document.getElementById('default-language');
    var previous = select.value;
    var checked = getCheckedLangs();
    select.innerHTML = '';
    checked.forEach(function (code) {
      var opt = document.createElement('option');
      opt.value = code;
      opt.textContent = LANG_NAMES[code] || code;
      select.appendChild(opt);
    });
    if (checked.indexOf(previous) !== -1) {
      select.value = previous;
    } else if (checked.length > 0) {
      select.value = checked[0];
    }
  }

  document.querySelectorAll('input[name="site-lang"]').forEach(function (cb) {
    cb.addEventListener('change', refreshDefaultLanguageSelect);
  });
  refreshDefaultLanguageSelect();

  document.getElementById('btn-step1').addEventListener('click', function () {
    var name = document.getElementById('company-name').value.trim();
    var sector = document.getElementById('sector').value;
    if (!name) { showError(1, 'Introduce el nombre de la empresa.'); return; }
    if (!sector) { showError(1, 'Selecciona un sector.'); return; }
    goToStep(2);
  });

  document.getElementById('btn-step2').addEventListener('click', function () {
    var checked = getCheckedLangs();
    if (checked.length === 0) { showError(2, 'Elige al menos un idioma.'); return; }
    goToStep(3);
  });

  document.getElementById('btn-back2').addEventListener('click', function () {
    goToStep(1);
  });

  document.getElementById('btn-step3').addEventListener('click', function () {
    goToStep(4);
  });

  document.getElementById('btn-skip3').addEventListener('click', function () {
    goToStep(4);
  });

  document.getElementById('btn-back4').addEventListener('click', function () {
    goToStep(3);
  });

  document.getElementById('finish-btn').addEventListener('click', finishSetup);

  document.getElementById('company-name').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') document.getElementById('btn-step1').click();
  });
  document.getElementById('panel-password-confirm').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') finishSetup();
  });

  function goToStep(step) {
    showError(currentStep, '');
    var prev = currentStep;
    document.getElementById('step-' + prev).classList.remove('active');
    document.getElementById('dot-' + prev).classList.remove('active');
    if (step > prev) {
      document.getElementById('dot-' + prev).classList.add('done');
    } else {
      document.getElementById('dot-' + prev).classList.remove('done');
    }
    // When going back, the target dot should not stay "done".
    if (step < prev) {
      document.getElementById('dot-' + step).classList.remove('done');
    }
    currentStep = step;
    document.getElementById('step-' + currentStep).classList.add('active');
    document.getElementById('dot-' + currentStep).classList.add('active');
  }

  function getSelectedSiteStyle() {
    var checked = document.querySelector('input[name="site-style"]:checked');
    return checked ? checked.value : 'calida';
  }

  async function finishSetup() {
    var password = document.getElementById('panel-password').value;
    var confirm = document.getElementById('panel-password-confirm').value;
    if (password.length < 8) { showError(4, 'La contraseña debe tener mínimo 8 caracteres.'); return; }
    if (password !== confirm) { showError(4, 'Las contraseñas no coinciden.'); return; }

    var checkedLangs = getCheckedLangs();
    if (checkedLangs.length === 0) {
      // Should not happen because step 2 validates, but guard anyway.
      showError(4, 'Elige al menos un idioma.');
      return;
    }
    var defaultLang = document.getElementById('default-language').value;
    if (checkedLangs.indexOf(defaultLang) === -1) defaultLang = checkedLangs[0];
    // Order: LANG_ORDER filtered by checked, with principal moved first.
    var languages = [defaultLang].concat(checkedLangs.filter(function (c) { return c !== defaultLang; }));

    var btn = document.getElementById('finish-btn');
    btn.disabled = true;
    btn.textContent = 'Guardando…';

    try {
      var res = await fetch('/api/setup/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: document.getElementById('company-name').value.trim(),
          sector: document.getElementById('sector').value,
          panelPassword: password,
          openrouterApiKey: document.getElementById('api-key').value.trim() || null,
          languages: languages,
          defaultLanguage: defaultLang,
          siteStyle: getSelectedSiteStyle()
        })
      });
      var data = await res.json();
      if (data.success) {
        window.location.href = '/panel';
      } else {
        showError(4, data.error || 'Error al guardar la configuración.');
        btn.disabled = false;
        btn.textContent = 'Finalizar configuración';
      }
    } catch (err) {
      showError(4, 'Error de conexión. Intenta de nuevo.');
      btn.disabled = false;
      btn.textContent = 'Finalizar configuración';
    }
  }

  function showError(step, msg) {
    var el = document.getElementById('error-' + step);
    if (!el) return;
    el.textContent = msg;
    el.style.display = msg ? 'block' : 'none';
  }
});
