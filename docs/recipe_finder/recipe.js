/* Recipe Finder: search TheMealDB by dish, by what's in the fridge, or by kind and cuisine. */

(function () {
  'use strict';

  const { $, read, write, el, getJson } = window.V3Tools;

  const API = 'https://www.themealdb.com/api/json/v1/1/';
  const SAVED_KEY = 'v3-recipe-saved';
  const LISTS_KEY = 'v3-recipe-lists';
  const LIST_DAYS = 30;
  const PAGE = 24;
  const MAX_FRIDGE = 3;

  const details = new Map(); // full recipes by id
  const byIngredient = new Map(); // ingredient name (lower case) -> list of recipe summaries
  const results = {}; // what each tab last found: { items, status, bad }
  let tab = 'search';
  let shown = PAGE;
  let fridge = [];
  let current = null; // the recipe being viewed
  let scrollBack = 0;
  let saved = read(SAVED_KEY, []);
  if (!Array.isArray(saved)) saved = [];

  const ask = (path) => getJson(API + path);
  const country = (meal) => meal.strCountry || meal.strArea || '';

  function summary(meal) {
    return { id: meal.idMeal, name: meal.strMeal, thumb: meal.strMealThumb, country: country(meal) };
  }

  const safeLink = (url) => /^https?:\/\//i.test(String(url || '')) ? url : '';
  const photo = (thumb, size) => (safeLink(thumb) ? thumb + '/' + size : '');

  /* Lists of ingredients, kinds and cuisines change rarely, so they are kept for a month. */
  async function lists() {
    const stored = read(LISTS_KEY, null);
    if (stored && stored.at > Date.now() - LIST_DAYS * 864e5 && stored.ingredients && stored.ingredients.length) return stored;
    const [ingredients, categories, areas] = await Promise.all([
      ask('list.php?i=list'), ask('list.php?c=list'), ask('list.php?a=list'),
    ]);
    const fresh = {
      at: Date.now(),
      ingredients: (ingredients.meals || []).map((m) => m.strIngredient).filter(Boolean).sort(),
      categories: (categories.meals || []).map((m) => m.strCategory).filter(Boolean),
      areas: (areas.meals || []).map((m) => ({ value: m.strArea, name: m.strCountry || m.strArea })).filter((a) => a.value),
    };
    write(LISTS_KEY, fresh);
    return fresh;
  }
  let listsPromise = null;
  const getLists = () => (listsPromise = listsPromise || lists().catch((error) => { listsPromise = null; throw error; }));

  /* Results */
  function setResults(name, items, status, bad) {
    results[name] = { items, status, bad: Boolean(bad) };
    if (name === tab) {
      shown = PAGE;
      renderResults();
    }
  }

  function setStatus(text, bad) {
    $('status').textContent = text;
    $('status').classList.toggle('is-bad', Boolean(bad));
  }

  function card(item) {
    const button = el('button', 'rf-card');
    button.type = 'button';
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.src = photo(item.thumb, 'small');
    const text = el('span', 'rf-card-text');
    text.append(el('strong', '', item.name));
    if (item.match) text.append(el('small', 'rf-match', item.match));
    else if (item.country) text.append(el('small', '', item.country));
    button.append(img, text);
    button.addEventListener('click', () => openRecipe(item.id));
    return button;
  }

  function renderResults() {
    const found = results[tab] || { items: [], status: '' };
    setStatus(found.status, found.bad);
    const items = found.items || [];
    $('results').replaceChildren(...items.slice(0, shown).map(card));
    if (tab === 'saved' && !items.length) {
      $('results').append(el('p', 'rf-empty', 'Recipes you save show here. Open one and tap Save.'));
    }
    $('more').hidden = items.length <= shown;
  }

  $('more').addEventListener('click', () => {
    shown += PAGE;
    renderResults();
  });

  async function run(name, status, task) {
    setResults(name, [], status);
    try {
      await task();
    } catch (_) {
      setResults(name, [], "Couldn't reach the recipe service. Check your connection and try again.", true);
    }
  }

  /* Dish search. When no dish has that name, recipes using it as an ingredient are shown instead. */
  $('search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const query = $('search-input').value.trim();
    if (!query) return;
    $('search-input').blur();
    run('search', 'Searching…', async () => {
      const data = await ask('search.php?s=' + encodeURIComponent(query));
      const meals = data.meals || [];
      meals.forEach((meal) => details.set(meal.idMeal, meal));
      if (meals.length) {
        setResults('search', meals.map(summary), meals.length === 1 ? '1 recipe' : meals.length + ' recipes');
        return;
      }
      const using = await recipesWith(query);
      if (using.length) {
        setResults('search', using, 'No dish called "' + query + '", but ' + using.length + (using.length === 1 ? ' recipe uses it.' : ' recipes use it.'));
      } else {
        setResults('search', [], 'Nothing found for "' + query + '". Try a shorter word, like "chicken" or "cake".');
      }
    });
  });

  /* Ingredients */
  async function recipesWith(ingredient) {
    const key = ingredient.toLowerCase();
    if (byIngredient.has(key)) return byIngredient.get(key);
    const data = await ask('filter.php?i=' + encodeURIComponent(ingredient.replace(/\s+/g, '_')));
    const list = (data.meals || []).map(summary);
    byIngredient.set(key, list);
    return list;
  }

  async function properName(typed) {
    try {
      const { ingredients } = await getLists();
      const lower = typed.toLowerCase();
      return ingredients.find((name) => name.toLowerCase() === lower)
        || ingredients.find((name) => name.toLowerCase() === lower.replace(/s$/, ''))
        || typed;
    } catch (_) {
      return typed;
    }
  }

  function renderFridge() {
    $('fridge-chips').replaceChildren(...fridge.map((name) => {
      const chip = el('button', 'chip chip-remove');
      chip.type = 'button';
      chip.setAttribute('aria-label', 'Remove ' + name);
      chip.append(el('span', '', '×'), document.createTextNode(name));
      chip.querySelector('span').setAttribute('aria-hidden', 'true');
      chip.addEventListener('click', () => {
        fridge = fridge.filter((n) => n !== name);
        renderFridge();
        findFromFridge();
      });
      return chip;
    }));
    const full = fridge.length >= MAX_FRIDGE;
    $('fridge-input').disabled = full;
    $('fridge-form').querySelector('button').disabled = full;
    $('fridge-input').placeholder = full ? 'Three is the most' : fridge.length ? 'Add another' : 'Add an ingredient, like eggs';
  }

  function findFromFridge() {
    if (!fridge.length) {
      setResults('fridge', [], '');
      return;
    }
    const wanted = fridge.slice();
    run('fridge', 'Looking…', async () => {
      const lists = await Promise.all(wanted.map(recipesWith));
      if (wanted.join('|') !== fridge.join('|')) return; // changed while loading
      const missing = wanted.filter((_, i) => !lists[i].length);
      const counts = new Map();
      lists.forEach((list) => list.forEach((item) => {
        const entry = counts.get(item.id) || { item, n: 0 };
        entry.n++;
        counts.set(item.id, entry);
      }));
      const total = wanted.length;
      const items = Array.from(counts.values())
        .sort((a, b) => b.n - a.n || a.item.name.localeCompare(b.item.name))
        .map(({ item, n }) => Object.assign({}, item, { match: total > 1 ? (n === total ? 'Uses all ' + total : 'Uses ' + n + ' of ' + total) : '' }));
      const all = items.filter((i) => i.match.startsWith('Uses all')).length;
      let status;
      if (!items.length) status = 'No recipes found. Try a simpler name, like "beef" instead of "beef mince".';
      else if (total === 1) status = items.length + (items.length === 1 ? ' recipe' : ' recipes');
      else if (all) status = all + (all === 1 ? ' recipe uses' : ' recipes use') + ' all ' + total + '.';
      else status = 'None use all ' + total + '. These use some of them.';
      if (missing.length && items.length) status += ' Nothing found for ' + missing.join(' or ') + '.';
      setResults('fridge', items, status);
    });
  }

  $('fridge-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const typed = $('fridge-input').value.trim();
    if (!typed || fridge.length >= MAX_FRIDGE) return;
    $('fridge-input').value = '';
    const name = await properName(typed);
    if (fridge.some((n) => n.toLowerCase() === name.toLowerCase())) return;
    fridge.push(name);
    renderFridge();
    findFromFridge();
  });

  // Picking a suggestion from the list adds it straight away.
  $('fridge-input').addEventListener('input', (event) => {
    if (event.inputType === 'insertReplacementText' || !event.inputType) {
      const value = $('fridge-input').value.trim().toLowerCase();
      const options = Array.from($('ingredient-list').options);
      if (options.some((o) => o.value.toLowerCase() === value)) $('fridge-form').requestSubmit();
    }
  });

  /* Browse */
  let browseChoice = '';
  function browse(kind, value, label) {
    browseChoice = kind + ':' + value;
    document.querySelectorAll('#categories .chip').forEach((chip) => {
      chip.setAttribute('aria-pressed', String(kind === 'c' && chip.textContent === value));
    });
    if (kind === 'c') $('cuisine').value = '';
    const asked = browseChoice;
    run('browse', 'Loading…', async () => {
      const data = await ask('filter.php?' + kind + '=' + encodeURIComponent(value));
      if (asked !== browseChoice) return;
      const items = (data.meals || []).map(summary).sort((a, b) => a.name.localeCompare(b.name));
      setResults('browse', items, items.length ? items.length + ' ' + label + ' recipes' : 'No ' + label + ' recipes yet.');
    });
  }

  $('cuisine').addEventListener('change', () => {
    const option = $('cuisine').selectedOptions[0];
    if (option && option.value) browse('a', option.value, option.textContent);
  });

  let browseReady = false;
  async function setupBrowse() {
    if (browseReady) return;
    try {
      const { categories, areas } = await getLists();
      browseReady = true;
      $('categories').replaceChildren(...categories.map((name) => {
        const chip = el('button', 'chip', name);
        chip.type = 'button';
        chip.setAttribute('aria-pressed', 'false');
        chip.addEventListener('click', () => browse('c', name, name.toLowerCase()));
        return chip;
      }));
      areas.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach((area) => {
        const option = el('option', '', area.name);
        option.value = area.value;
        $('cuisine').append(option);
      });
      if (!results.browse) setStatus('Pick a kind of dish or a country.');
    } catch (_) {
      setResults('browse', [], "Couldn't load the lists. Check your connection.", true);
    }
  }

  let ingredientsReady = false;
  async function setupIngredients() {
    if (ingredientsReady) return;
    try {
      const { ingredients } = await getLists();
      ingredientsReady = true;
      $('ingredient-list').replaceChildren(...ingredients.map((name) => {
        const option = el('option');
        option.value = name;
        return option;
      }));
    } catch (_) { /* typing still works without suggestions */ }
  }

  /* Saved */
  const isSaved = (id) => saved.some((s) => s.id === id);
  function showSaved() {
    const n = saved.length;
    setResults('saved', saved.slice(), n ? n + (n === 1 ? ' saved recipe' : ' saved recipes') : '');
  }

  /* Tabs */
  window.V3Tools.setupTabs('v3-recipe-tab', (name) => {
    tab = name;
    shown = PAGE;
    if (name === 'saved') showSaved();
    if (name === 'browse') setupBrowse();
    if (name === 'fridge') setupIngredients();
    renderResults();
    if (name === 'fridge' && !fridge.length && !results.fridge) setStatus('');
  });

  /* One recipe */
  function steps(text) {
    let lines = String(text || '').split(/\r?\n+/).map((line) => line.trim()).filter(Boolean)
      .filter((line) => !/^(step\s*)?\d+[.:)]?$/i.test(line))
      .map((line) => line.replace(/^(step\s*\d+\s*[.:)-]?\s*|\d+[.)]\s+)/i, '').trim())
      .filter(Boolean);
    if (lines.length === 1 && lines[0].length > 300) {
      const sentences = lines[0].split(/(?<=[.!?])\s+(?=[A-Z])/);
      lines = [];
      for (let i = 0; i < sentences.length; i += 2) lines.push(sentences.slice(i, i + 2).join(' '));
    }
    return lines;
  }

  function ingredients(meal) {
    const list = [];
    for (let i = 1; i <= 20; i++) {
      const name = String(meal['strIngredient' + i] || '').trim();
      if (name) list.push({ name, amount: String(meal['strMeasure' + i] || '').trim() });
    }
    return list;
  }

  function updateHave() {
    const boxes = $('ingredients').querySelectorAll('input');
    const ticked = Array.from(boxes).filter((b) => b.checked).length;
    $('have-count').textContent = ticked ? ticked + ' of ' + boxes.length + ' ready' : boxes.length + ' things';
  }

  function renderRecipe(meal) {
    current = summary(meal);
    $('recipe-img').src = photo(meal.strMealThumb, 'medium');
    $('recipe-img').alt = meal.strMeal;
    $('recipe-name').textContent = meal.strMeal;

    const tags = [meal.strCategory, country(meal)]
      .concat(String(meal.strTags || '').split(',').map((t) => t.trim()))
      .filter((t, i, all) => t && all.indexOf(t) === i);
    $('recipe-tags').replaceChildren(...tags.map((t) => el('span', 'chip chip-static', t)));

    $('ingredients').replaceChildren(...ingredients(meal).map((item) => {
      const li = el('li');
      const label = el('label');
      const box = el('input');
      box.type = 'checkbox';
      box.addEventListener('change', updateHave);
      const img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = 'https://www.themealdb.com/images/ingredients/' + encodeURIComponent(item.name) + '-small.png';
      img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
      label.append(box, img, el('span', 'rf-item', item.name), el('span', 'rf-amount', item.amount));
      li.append(label);
      return li;
    }));
    updateHave();

    $('steps').replaceChildren(...steps(meal.strInstructions).map((text) => {
      const li = el('li');
      const button = el('button', '', text);
      button.type = 'button';
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => {
        button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
      });
      li.append(button);
      return li;
    }));

    const links = [];
    if (safeLink(meal.strYoutube)) links.push(['Watch the video', meal.strYoutube]);
    if (safeLink(meal.strSource)) links.push(['Original recipe', meal.strSource]);
    $('links').replaceChildren(...links.map(([text, href]) => {
      const a = el('a', '', text + ' ↗');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      return a;
    }));
    renderSave();
  }

  function renderSave() {
    const on = Boolean(current) && isSaved(current.id);
    $('save').setAttribute('aria-pressed', String(on));
    $('save').textContent = on ? '♥ Saved' : '♡ Save';
  }

  $('save').addEventListener('click', () => {
    if (!current) return;
    if (isSaved(current.id)) saved = saved.filter((s) => s.id !== current.id);
    else saved.unshift(current);
    write(SAVED_KEY, saved);
    renderSave();
    if (tab === 'saved') showSaved();
  });

  function showRecipeView(on) {
    if (on) scrollBack = window.scrollY;
    $('find').hidden = on;
    $('recipe').hidden = !on;
    window.scrollTo(0, on ? 0 : scrollBack);
    if (!on) {
      current = null;
      stayAwake(false);
      $('awake').checked = false;
    }
  }

  let opening = 0;
  async function openRecipe(id) {
    const ticket = ++opening;
    let meal = details.get(id);
    if (!meal) {
      setStatus('Opening…');
      try {
        const data = await ask('lookup.php?i=' + encodeURIComponent(id));
        meal = data.meals && data.meals[0];
      } catch (_) { /* shown below */ }
      if (ticket !== opening) return;
      if (!meal) {
        setStatus("Couldn't open that recipe. Try again.", true);
        return;
      }
      details.set(id, meal);
      renderResults(); // puts the tab's own status back
    }
    renderRecipe(meal);
    showRecipeView(true);
    $('back').focus({ preventScroll: true });
  }

  $('back').addEventListener('click', () => showRecipeView(false));

  $('surprise').addEventListener('click', async () => {
    const ticket = ++opening;
    setStatus('Picking a recipe…');
    try {
      const data = await ask('random.php');
      const meal = data.meals && data.meals[0];
      if (!meal || ticket !== opening) return;
      details.set(meal.idMeal, meal);
      renderResults();
      renderRecipe(meal);
      showRecipeView(true);
    } catch (_) {
      if (ticket === opening) setStatus("Couldn't reach the recipe service. Try again.", true);
    }
  });

  /* Keep the screen on while cooking, where the browser allows it. */
  let lock = null;
  let wantAwake = false;
  async function stayAwake(on) {
    wantAwake = on;
    if (!on) {
      if (lock) lock.release().catch(() => {});
      lock = null;
      return;
    }
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } catch (_) {
      $('awake').checked = false;
      wantAwake = false;
    }
  }
  if ('wakeLock' in navigator) {
    $('awake-row').hidden = false;
    $('awake').addEventListener('change', () => stayAwake($('awake').checked));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && wantAwake && !lock) stayAwake(true);
    });
  }

  window.V3Keys.add([
    { keys: ['/'], label: '/', does: 'Search for a dish', run: () => {
      if (!$('recipe').hidden) return false;
      document.querySelector('[data-tab="search"]').click();
      $('search-input').focus();
      return true;
    } },
    { keys: ['Escape', 'b'], label: 'Esc or B', does: 'Back to the list', press: '#back' },
    { keys: ['s'], label: 'S', does: 'Save or unsave the recipe', press: '#save' },
    { keys: ['r'], label: 'R', does: 'Surprise me', press: '#surprise' },
  ]);

  renderFridge();
})();
