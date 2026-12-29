// The offline screen is shown at the address the person asked for, so loading that address again opens the right page.
(() => {
  const retry = () => window.location.reload();
  document.querySelector('#retry').addEventListener('click', retry);
  window.addEventListener('online', retry);
})();
