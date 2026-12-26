'use strict';
// Shared shell for all three routes. Each link keeps its own URL and login action.
(() => {
  const portals = {
    index: {
      name: 'الطالب', url: '/', icon: 'M12 3 1 8l11 5 11-5zM5 10v6q7 6 14 0v-6M22 9v7',
      description: 'أدخل رمزك من ٤ أو ٥ أرقام لفتح المصحف ومتابعة وردك.',
      action: 'فتح المصحف', help: 'يرسل لك معلّم الحلقة رمزًا خاصًا بك. إذا فقدته، اطلب منه تجديد الرمز.',
      privacy: 'يبقى صوتك على جهازك أثناء التسميع'
    },
    teacher: {
      name: 'المعلّم', url: '/teacher', icon: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
      description: 'أدخل رمز المعلّم لمتابعة طلابك وإعداد خططهم.',
      action: 'دخول المعلّم', help: 'استخدم رمز المعلّم المكوّن من خمسة أرقام. إذا لم يصلك الرمز، تواصل مع مسؤول المنصة.'
    },
    admin: {
      name: 'المدير', url: '/admin', icon: 'M12 2 3.5 5.5v6Q4 18 12 22q8-4 8.5-10.5v-6ZM8.5 12l2.5 2.5 5-5',
      description: 'أدخل رمز المدير لإدارة الحلقات وحسابات الطلاب.',
      action: 'دخول المدير', help: 'استخدم الرمز المكوّن من خمسة أرقام الذي حدّده مسؤول المنصة عند إعدادها. تواصل معه لاستعادة الوصول.'
    }
  };
  const page = document.body.dataset.page;
  const current = portals[page];
  const student = page === 'index';
  const lengthHint = student ? 'أربعة أو خمسة أرقام' : 'خمسة أرقام';
  const icon = path => `<svg class="glyph" aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
  const eye = 'M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0';
  const theme = document.documentElement.classList;
  try {
    const saved = localStorage.getItem('mirdad-theme');
    theme.toggle('dark', saved === 'dark' || (!saved && matchMedia('(prefers-color-scheme: dark)').matches));
  } catch {}
  document.getElementById('siteHeader').innerHTML = `
    <div class="line">
      <div class="brand"><img src="/mark.svg" width="46" height="46" alt="">مِرْداد</div>
      <nav aria-label="لوحات المتابعة">
        <a href="/teacher" ${page === 'teacher' ? 'aria-current="page"' : ''}>${icon(portals.teacher.icon)}لوحة المعلّم</a>
        <a href="/admin" ${page === 'admin' ? 'aria-current="page"' : ''}>${icon(portals.admin.icon)}لوحة المدير</a>
      </nav>
      <div class="tools">
        ${page === 'index' ? '' : '<button id="history" hidden>السجل</button>'}
        <button type="button" id="themeBtn" title="تبديل المظهر" aria-label="تبديل المظهر">
          ${icon('M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z')}
          ${icon('M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4')}
        </button>
        <button id="exit" hidden>${icon('M10 4H4v16h6m-1-8h12m-4-4 4 4-4 4')}خروج</button>
      </div>
    </div>`;
  document.getElementById('gate').innerHTML = `
    <div class="signin">
      <form id="login">
        <h1>مرحبًا بك في مِرْداد</h1>
        <p>${current.description}</p>
        <nav aria-label="بوابات الدخول">
          ${Object.values(portals).map(p => `<a href="${p.url}" ${p === current ? 'aria-current="page"' : ''}>${icon(p.icon)}${p.name}</a>`).join('')}
        </nav>
        <div class="code-label">
          <label for="code">رمز ${current.name}</label>
          <button type="button" id="reveal" aria-controls="code" aria-pressed="false">
            ${icon(eye)}${icon('M2 2l20 20M9 5q7-2 13 7l-3 4M5 8l-3 4q6 9 13 7M10 10a3 3 0 0 0 4 4')}
            <span>إظهار الرمز</span>
          </button>
        </div>
        <div class="pass" dir="ltr">
          <input type="password" autocomplete="current-password" required inputmode="numeric" pattern="[0-9]{${student ? '4,5' : '5'}}" minlength="${student ? 4 : 5}" maxlength="5" id="code" aria-describedby="pinHint error">
          <div id="digits" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
        </div>
        <span class="sr-only" id="pinHint">يتكوّن الرمز من ${lengthHint}</span>
        <p id="error" role="alert"></p>
        <button class="primary wide">${current.action}${icon('M20 12H4m7-7-7 7 7 7')}</button>
        <details class="help">
          <summary>${icon('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2q-2 1-2 3m0 3v.1')}أين أجد رمز الدخول؟</summary>
          <p>${current.help}</p>
        </details>
      </form>
      <small class="privacy">${icon('M12 2 3.5 5.5v6Q4 18 12 22q8-4 8.5-10.5v-6ZM8.5 12l2.5 2.5 5-5')}${current.privacy || 'حافظ على خصوصية رمز الدخول'}</small>
    </div>
    <figure class="sanctuary">
      <figcaption>
        <div>﴿ وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ فَهَلْ مِن مُّدَّكِرٍ ﴾</div>
        <span>سورة القمر <b>۞</b> الآية ١٧</span>
      </figcaption>
    </figure>`;

  // One native field keeps autofill, paste, selection and Arabic numerals working together.
  const input = document.getElementById('code');
  const digits = [...document.getElementById('digits').children];
  const reveal = document.getElementById('reveal');
  function paint() {
    const start = input.selectionStart, end = input.selectionEnd;
    // Student codes can end after the fourth digit. Keep a single native input for either length.
    digits[4].hidden = student && input.value.length < 5;
    digits.forEach((digit, i) => {
      digit.textContent = input.value[i] ? (input.type === 'password' ? '•' : input.value[i]) : '';
      digit.classList.toggle('current', start === end ? i === Math.min(start, digits[4].hidden ? 3 : 4) : i >= start && i < end);
    });
  }
  paint();
  input.oninvalid = e => {
    e.preventDefault();
    document.getElementById('error').textContent = 'أدخل رمز الدخول المكوّن من ' + lengthHint + '.';
    input.focus();
  };
  input.oninput = () => {
    const normalized = input.value.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15)).replace(/[^0-9]/g,'').slice(0,5);
    if (input.value !== normalized) input.value = normalized;
    document.getElementById('error').textContent = '';
    paint();
  };
  input.addEventListener('click', e => {
    if (e.detail && input.selectionStart === input.selectionEnd) {
      const index = Math.min(Math.floor((digits[4].hidden ? 4 : 5) * e.offsetX / input.clientWidth), input.value.length);
      input.setSelectionRange(index, index + 1);
    }
    paint();
  });
  input.addEventListener('focus', paint);
  input.addEventListener('change', paint);
  window.addEventListener('pageshow', paint);
  document.addEventListener('selectionchange', () => { if (document.activeElement === input) paint(); });
  reveal.onclick = () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    reveal.setAttribute('aria-pressed', String(show));
    reveal.querySelector('span').textContent = show ? 'إخفاء الرمز' : 'إظهار الرمز';
    paint();
  };
  document.getElementById('login').onreset = () => {
    if (input.type === 'text') reveal.click();
    queueMicrotask(paint);
  };
})();
