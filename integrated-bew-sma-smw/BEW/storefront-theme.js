(() => {
  try {
    if (localStorage.getItem('v0theme') === 'light') {
      document.documentElement.dataset.theme = 'light';
    }
  } catch {
    // Retain the default theme when storage is unavailable.
  }
})();
