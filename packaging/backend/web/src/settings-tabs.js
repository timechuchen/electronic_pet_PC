export function initSettingsTabs() {
  const tablist = document.getElementById('settings-tabs');
  const tabs = [...tablist.querySelectorAll('[role="tab"]')];
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
  const content = panels[0].parentElement;
  const compact = matchMedia('(max-width: 920px)');

  function updateOrientation() {
    tablist.setAttribute('aria-orientation', compact.matches ? 'horizontal' : 'vertical');
  }

  function select(index) {
    if (tabs[index].getAttribute('aria-selected') === 'true') return;
    tabs.forEach((tab, i) => {
      const selected = i === index;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      panels[i].hidden = !selected;
    });
    content.scrollTop = 0;
    // When the narrow layout is already scrolled into the settings, keep
    // the new section heading in view below the sticky navigation.
    if (compact.matches && content.getBoundingClientRect().top < tablist.getBoundingClientRect().bottom) {
      content.scrollIntoView({block:'start'});
    }
  }

  tablist.addEventListener('click', event => {
    const index = tabs.indexOf(event.target.closest('[role="tab"]'));
    if (index >= 0) select(index);
  });
  tablist.addEventListener('keydown', event => {
    const index = tabs.indexOf(event.target);
    if (index < 0) return;
    const nextKey = compact.matches ? 'ArrowRight' : 'ArrowDown';
    const previousKey = compact.matches ? 'ArrowLeft' : 'ArrowUp';
    const next = {
      Home:0, End:tabs.length - 1,
      [nextKey]:(index + 1) % tabs.length,
      [previousKey]:(index + tabs.length - 1) % tabs.length,
    }[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    select(next);
    tabs[next].focus({preventScroll:true});
  });
  compact.addEventListener('change', updateOrientation);
  updateOrientation();
  tablist.hidden = false;
}
