/*
 * يطبّق الوضع المحفوظ قبل أول رسم للصفحة لتجنّب وميض الوضع الداكن.
 * الوضع الافتراضي داكن، والاختيار يُحفظ محليًا في متصفح الزائر فقط.
 */
(function () {
  try {
    var saved = window.localStorage.getItem('loda.theme');
    if (saved === 'light' || saved === 'dark') {
      document.documentElement.setAttribute('data-theme', saved);
    }
  } catch (error) {
    /* التخزين المحلي معطّل: نُبقي الوضع الداكن الافتراضي. */
  }
})();
