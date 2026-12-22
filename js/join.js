// The Share button on the join page: native share sheet where it exists, otherwise copies the link.
const btn = document.getElementById('share');
btn?.addEventListener('click', async () => {
  const data = { title: 'Quorum', text: 'Quorum tracks your attendance and tells you how many classes you can miss.', url: location.href };
  try {
    if (navigator.share) { await navigator.share(data); return; }
    await navigator.clipboard.writeText(location.href);
    btn.textContent = 'Link copied';
  } catch (e) { if (e?.name !== 'AbortError') btn.textContent = location.href; }
});
