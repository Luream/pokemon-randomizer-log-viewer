(function () {
  function normalizeKey(value = '') {
    return String(value)
      .trim()
      .toLocaleLowerCase('de-DE')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ');
  }

  function escapeHtml(value = '') {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function escapeAttribute(value = '') {
    return escapeHtml(value).replace(/"/g, '&quot;');
  }

  function extractSection(text, startMarker, endMarkers = []) {
    const start = text.indexOf(startMarker);
    if (start === -1) {
      return '';
    }

    const contentStart = start + startMarker.length;
    const possibleEnds = endMarkers
      .map((marker) => text.indexOf(marker, contentStart))
      .filter((index) => index !== -1);

    const end = possibleEnds.length ? Math.min(...possibleEnds) : text.length;
    return text.slice(contentStart, end).trim();
  }

  function splitLocationLabel(label) {
    const suffixes = [
      'Doubles Grass',
      'Shaking Spots',
      'Surfing Spots',
      'Fishing Spots',
      'Grass/Cave',
      'Surfing',
      'Fishing'
    ];

    for (const suffix of suffixes) {
      if (label.endsWith(suffix)) {
        return {
          area: label.slice(0, -suffix.length).trim(),
          method: suffix
        };
      }
    }

    return { area: label.trim(), method: 'Unknown' };
  }

  function parseItemText(itemText = '') {
    if (!itemText.trim()) {
      return [];
    }

    return itemText
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((raw) => {
        const match = raw.match(/^(.*?)\s*\((.*?)\)$/);
        return {
          raw,
          name: match ? match[1].trim() : raw,
          note: match ? match[2].trim() : ''
        };
      });
  }

  function parsePokemonSection(sectionText) {
    return sectionText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && /^\d+\|/.test(line))
      .map((line) => {
        const parts = line.split('|').map((part) => part.trim());
        const [num, name, type, hp, atk, def, spe, satk, sdef, ability1, ability2, ability3, itemText = ''] = parts;

        return {
          num: Number(num),
          name,
          type,
          hp,
          atk,
          def,
          spe,
          satk,
          sdef,
          ability1,
          ability2,
          ability3,
          itemText,
          items: parseItemText(itemText)
        };
      })
      .sort((a, b) => a.num - b.num);
  }

  function parseStaticSection(sectionText) {
    return sectionText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.includes('=>'))
      .map((line) => {
        const [source, target] = line.split('=>').map((part) => part.trim());
        return { source, target };
      });
  }

  function parseEncounter(rawEntry) {
    const cleaned = rawEntry.trim();
    const levelMatch = cleaned.match(/^(.*?)\s+Lv(?:s)?\s*([0-9-]+)$/i);

    return {
      raw: cleaned,
      pokemon: levelMatch ? levelMatch[1].trim() : cleaned,
      levels: levelMatch ? levelMatch[2].trim() : ''
    };
  }

  function parseWildSection(sectionText) {
    return sectionText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith('Set #'))
      .map((line) => {
        const match = line.match(/^Set #(\d+) - (.+?) \(rate=(\d+)\) - (.+)$/);
        if (!match) {
          return null;
        }

        const [, setId, locationLabel, rate, encounterText] = match;
        const locationParts = splitLocationLabel(locationLabel);

        return {
          setId: Number(setId),
          location: locationLabel.trim(),
          area: locationParts.area,
          method: locationParts.method,
          rate: Number(rate),
          encounterText: encounterText.trim(),
          encounters: encounterText
            .split(',')
            .map((entry) => parseEncounter(entry))
            .filter((entry) => entry.pokemon)
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.setId - b.setId);
  }

  function buildIndices(pokemon, staticEncounters, wildSets) {
    const pokemonMap = new Map();
    const itemMap = new Map();
    const availabilityMap = new Map();
    const staticMap = new Map();

    pokemon.forEach((entry) => {
      pokemonMap.set(normalizeKey(entry.name), entry);

      entry.items.forEach((item) => {
        const key = normalizeKey(item.name);
        if (!itemMap.has(key)) {
          itemMap.set(key, []);
        }
        itemMap.get(key).push({
          pokemon: entry,
          note: item.note,
          raw: item.raw
        });
      });
    });

    staticEncounters.forEach((entry) => {
      const key = normalizeKey(entry.target);
        if (!staticMap.has(key)) {
          staticMap.set(key, []);
        }
        staticMap.get(key).push(entry);
    });

    wildSets.forEach((set) => {
      set.encounters.forEach((encounter) => {
        const key = normalizeKey(encounter.pokemon);
        if (!availabilityMap.has(key)) {
          availabilityMap.set(key, []);
        }
        availabilityMap.get(key).push({
          setId: set.setId,
          location: set.location,
          area: set.area,
          method: set.method,
          rate: set.rate,
          raw: encounter.raw,
          levels: encounter.levels
        });
      });
    });

    const itemNames = [...itemMap.values()]
      .flat()
      .map((entry) => entry.raw)
      .filter(Boolean);

    const uniqueItemNames = [...itemMap.keys()]
      .map((key) => itemMap.get(key)?.[0]?.raw.split(' (')[0].trim() || '')
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'de'));

    return {
      pokemonMap,
      itemMap,
      availabilityMap,
      staticMap,
      itemNames,
      uniqueItemNames
    };
  }

  function parseLog(text) {
    const pokemonSection = extractSection(text, '--Pokemon Base Stats & Types--', ['Pokemon Movesets:', '--Trainers Pokemon--']);
    const staticSection = extractSection(text, '--Static Pokemon--', ['--Wild Pokemon--']);
    const wildSection = extractSection(text, '--Wild Pokemon--', ['Randomization of Pokemon']);

    const pokemon = parsePokemonSection(pokemonSection);
    const staticEncounters = parseStaticSection(staticSection);
    const wildSets = parseWildSection(wildSection);
    const indices = buildIndices(pokemon, staticEncounters, wildSets);

    return {
      pokemon,
      staticEncounters,
      wildSets,
      ...indices
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      parseLog,
      normalizeKey,
      splitLocationLabel,
      parseItemText
    };
  }

  if (typeof document === 'undefined') {
    return;
  }

  const state = {
    fileName: '',
    pokemon: [],
    staticEncounters: [],
    wildSets: [],
    pokemonMap: new Map(),
    itemMap: new Map(),
    availabilityMap: new Map(),
    staticMap: new Map(),
    uniqueItemNames: [],
    selectedPokemon: '',
    selectedItem: ''
  };

  const refs = {};

  document.addEventListener('DOMContentLoaded', () => {
    refs.dropzone = document.getElementById('dropzone');
    refs.fileInput = document.getElementById('fileInput');
    refs.browseButton = document.getElementById('browseButton');
    refs.statusMessage = document.getElementById('statusMessage');
    refs.dashboard = document.getElementById('dashboard');
    refs.pokemonCount = document.getElementById('pokemonCount');
    refs.itemCount = document.getElementById('itemCount');
    refs.locationCount = document.getElementById('locationCount');
    refs.pokemonSearch = document.getElementById('pokemonSearch');
    refs.itemSearch = document.getElementById('itemSearch');
    refs.pokemonOptions = document.getElementById('pokemonOptions');
    refs.itemOptions = document.getElementById('itemOptions');
    refs.pokemonPanel = document.getElementById('pokemonPanel');
    refs.itemPanel = document.getElementById('itemPanel');

    refs.browseButton.addEventListener('click', () => refs.fileInput.click());
    refs.dropzone.addEventListener('click', (event) => {
      if (event.target.id !== 'browseButton') {
        refs.fileInput.click();
      }
    });

    refs.dropzone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        refs.fileInput.click();
      }
    });

    ['dragenter', 'dragover'].forEach((type) => {
      refs.dropzone.addEventListener(type, (event) => {
        event.preventDefault();
        refs.dropzone.classList.add('is-dragging');
      });
    });

    ['dragleave', 'drop'].forEach((type) => {
      refs.dropzone.addEventListener(type, (event) => {
        event.preventDefault();
        refs.dropzone.classList.remove('is-dragging');
      });
    });

    refs.dropzone.addEventListener('drop', (event) => {
      const [file] = event.dataTransfer.files;
      if (file) {
        loadFile(file);
      }
    });

    refs.fileInput.addEventListener('change', (event) => {
      const [file] = event.target.files;
      if (file) {
        loadFile(file);
      }
    });

    refs.pokemonSearch.addEventListener('input', () => tryAutoSelect('pokemon'));
    refs.itemSearch.addEventListener('input', () => tryAutoSelect('item'));
    refs.pokemonSearch.addEventListener('change', () => commitSelection('pokemon'));
    refs.itemSearch.addEventListener('change', () => commitSelection('item'));

    document.addEventListener('click', handleDelegatedClicks);
  });

  async function loadFile(file) {
    try {
      showStatus(`Loading ${file.name}...`);
      const text = await file.text();
      const parsed = parseLog(text);

      if (!parsed.pokemon.length) {
        throw new Error('No Pokémon data section could be parsed from this file.');
      }

      state.fileName = file.name;
      state.pokemon = parsed.pokemon;
      state.staticEncounters = parsed.staticEncounters;
      state.wildSets = parsed.wildSets;
      state.pokemonMap = parsed.pokemonMap;
      state.itemMap = parsed.itemMap;
      state.availabilityMap = parsed.availabilityMap;
      state.staticMap = parsed.staticMap;
      state.uniqueItemNames = parsed.uniqueItemNames;
      state.selectedPokemon = parsed.pokemon[0]?.name || '';
      state.selectedItem = parsed.uniqueItemNames[0] || '';

      refs.pokemonSearch.value = state.selectedPokemon;
      refs.itemSearch.value = state.selectedItem;

      render();
      showStatus(`Loaded ${file.name} successfully.`, 'success');
    } catch (error) {
      console.error(error);
      showStatus(error.message || 'The file could not be loaded.', 'error');
    }
  }

  function showStatus(message, kind = '') {
    refs.statusMessage.textContent = message;
    refs.statusMessage.className = 'status-message';
    if (kind) {
      refs.statusMessage.classList.add(kind);
    }
  }

  function tryAutoSelect(type) {
    const input = type === 'pokemon' ? refs.pokemonSearch : refs.itemSearch;
    const options = type === 'pokemon' ? state.pokemon.map((entry) => entry.name) : state.uniqueItemNames;
    const match = pickBestMatch(input.value, options);

    if (!match) {
      return;
    }

    if (type === 'pokemon') {
      state.selectedPokemon = match;
      refs.pokemonSearch.value = match;
      renderPokemonPanel();
    } else {
      state.selectedItem = match;
      refs.itemSearch.value = match;
      renderItemPanel();
    }
  }

  function commitSelection(type) {
    const input = type === 'pokemon' ? refs.pokemonSearch : refs.itemSearch;
    const options = type === 'pokemon' ? state.pokemon.map((entry) => entry.name) : state.uniqueItemNames;

    if (!input.value.trim()) {
      if (type === 'pokemon') {
        state.selectedPokemon = '';
        renderPokemonPanel();
      } else {
        state.selectedItem = '';
        renderItemPanel();
      }
      return;
    }

    const match = pickBestMatch(input.value, options);
    if (!match) {
      showStatus(`No ${type === 'pokemon' ? 'Pokémon' : 'item'} matched "${input.value}".`, 'error');
      return;
    }

    showStatus(`Loaded ${state.fileName || 'log file'} successfully.`, 'success');
    if (type === 'pokemon') {
      state.selectedPokemon = match;
      refs.pokemonSearch.value = match;
      renderPokemonPanel();
    } else {
      state.selectedItem = match;
      refs.itemSearch.value = match;
      renderItemPanel();
    }
  }

  function pickBestMatch(value, options) {
    const target = normalizeKey(value);
    if (!target) {
      return '';
    }

    const exact = options.find((option) => normalizeKey(option) === target);
    if (exact) {
      return exact;
    }

    const partials = options.filter((option) => normalizeKey(option).includes(target));
    return partials.length === 1 ? partials[0] : '';
  }

  function handleDelegatedClicks(event) {
    const pokemonButton = event.target.closest('[data-pokemon-name]');
    if (pokemonButton) {
      const name = pokemonButton.getAttribute('data-pokemon-name');
      state.selectedPokemon = name;
      refs.pokemonSearch.value = name;
      renderPokemonPanel();
      return;
    }

    const itemButton = event.target.closest('[data-item-name]');
    if (itemButton) {
      const name = itemButton.getAttribute('data-item-name');
      state.selectedItem = name;
      refs.itemSearch.value = name;
      renderItemPanel();
    }
  }

  function render() {
    refs.dashboard.classList.remove('hidden');
    refs.pokemonCount.textContent = String(state.pokemon.length);
    refs.itemCount.textContent = String(state.uniqueItemNames.length);
    refs.locationCount.textContent = String(state.wildSets.length);

    refs.pokemonOptions.innerHTML = state.pokemon
      .map((entry) => `<option value="${escapeAttribute(entry.name)}"></option>`)
      .join('');

    refs.itemOptions.innerHTML = state.uniqueItemNames
      .map((item) => `<option value="${escapeAttribute(item)}"></option>`)
      .join('');

    renderPokemonPanel();
    renderItemPanel();
  }

  function getAggregatedAvailability(pokemonName) {
    const entries = state.availabilityMap.get(normalizeKey(pokemonName)) || [];
    const grouped = new Map();

    entries.forEach((entry) => {
      const key = `${entry.location}__${entry.rate}`;
      if (!grouped.has(key)) {
        grouped.set(key, {
          ...entry,
          slotCount: 0,
          levels: new Set()
        });
      }

      const target = grouped.get(key);
      target.slotCount += 1;
      if (entry.levels) {
        target.levels.add(entry.levels);
      }
    });

    return [...grouped.values()]
      .map((entry) => ({
        ...entry,
        levelsText: [...entry.levels].join(', ')
      }))
      .sort((a, b) => a.setId - b.setId);
  }

  function summarizeAvailabilityForPokemon(pokemonName, limit = 3) {
    const wildLocations = getAggregatedAvailability(pokemonName)
      .slice(0, limit)
      .map((entry) => `${entry.area} (${entry.method})`);

    const staticMatches = (state.staticMap.get(normalizeKey(pokemonName)) || [])
      .slice(0, 1)
      .map((entry) => `Static: ${entry.source}`);

    const combined = [...wildLocations, ...staticMatches];
    const total = getAggregatedAvailability(pokemonName).length + (state.staticMap.get(normalizeKey(pokemonName)) || []).length;
    const extra = total - combined.length;

    if (!combined.length) {
      return 'No location data in this log';
    }

    return `${combined.join(' · ')}${extra > 0 ? ` +${extra} more` : ''}`;
  }

  function renderPokemonPanel() {
    const pokemon = state.pokemonMap.get(normalizeKey(state.selectedPokemon));

    if (!pokemon) {
      refs.pokemonPanel.innerHTML = `
        <div class="empty-panel">
          <h2>Pokémon details</h2>
          <p>Select a Pokémon to inspect its held items and encounter locations.</p>
        </div>
      `;
      return;
    }

    const types = pokemon.type
      .split('/')
      .filter(Boolean)
      .map((type) => `<span class="pill">${escapeHtml(type)}</span>`)
      .join('');

    const abilities = [pokemon.ability1, pokemon.ability2, pokemon.ability3]
      .filter((ability) => ability && ability !== '-')
      .map((ability) => `<span class="ability-chip">${escapeHtml(ability)}</span>`)
      .join('');

    const items = pokemon.items.length
      ? pokemon.items
          .map(
            (item) => `
              <button type="button" class="chip-button" data-item-name="${escapeAttribute(item.name)}">
                ${escapeHtml(item.name)}
                ${item.note ? `<span class="chip-meta">${escapeHtml(item.note)}</span>` : ''}
              </button>
            `
          )
          .join('')
      : '<p class="empty-note">No held item is listed for this Pokémon.</p>';

    const availability = getAggregatedAvailability(pokemon.name);
    const availabilityRows = availability.length
      ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Area</th>
                <th>Method</th>
                <th>Levels</th>
                <th>Slots</th>
              </tr>
            </thead>
            <tbody>
              ${availability
                .map(
                  (entry) => `
                    <tr>
                      <td>${escapeHtml(entry.area)}</td>
                      <td>${escapeHtml(entry.method)}</td>
                      <td>${escapeHtml(entry.levelsText || '—')}</td>
                      <td>${escapeHtml(String(entry.slotCount))}</td>
                    </tr>
                  `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
      : '<p class="empty-note">No wild encounter entry was found for this Pokémon.</p>';

    const staticMatches = state.staticMap.get(normalizeKey(pokemon.name)) || [];
    const staticRows = staticMatches.length
      ? `
        <ul class="list-block">
          ${staticMatches.map((entry) => `<li><strong>${escapeHtml(entry.source)}</strong> becomes ${escapeHtml(entry.target)}</li>`).join('')}
        </ul>
      `
      : '<p class="empty-note">No static encounter entry was found for this Pokémon.</p>';

    refs.pokemonPanel.innerHTML = `
      <div class="panel-header">
        <div>
          <p class="panel-eyebrow">Pokémon</p>
          <h2>${escapeHtml(pokemon.name)} <span class="muted">#${escapeHtml(String(pokemon.num))}</span></h2>
          <div class="pill-row">${types}</div>
        </div>
        <div class="soft-pill">${availability.length} wild areas</div>
      </div>

      <div class="section-block">
        <h3>Held items</h3>
        <div class="chip-row">${items}</div>
      </div>

      <div class="section-block">
        <h3>Abilities</h3>
        <div class="chip-row">${abilities || '<span class="empty-note">No abilities listed.</span>'}</div>
      </div>

      <div class="section-block">
        <h3>Base stats</h3>
        <div class="mini-stats-grid">
          <div class="mini-stat"><strong>HP</strong><span>${escapeHtml(pokemon.hp)}</span></div>
          <div class="mini-stat"><strong>ATK</strong><span>${escapeHtml(pokemon.atk)}</span></div>
          <div class="mini-stat"><strong>DEF</strong><span>${escapeHtml(pokemon.def)}</span></div>
          <div class="mini-stat"><strong>SPE</strong><span>${escapeHtml(pokemon.spe)}</span></div>
          <div class="mini-stat"><strong>SATK</strong><span>${escapeHtml(pokemon.satk)}</span></div>
          <div class="mini-stat"><strong>SDEF</strong><span>${escapeHtml(pokemon.sdef)}</span></div>
        </div>
      </div>

      <div class="section-block">
        <h3>Wild availability</h3>
        ${availabilityRows}
      </div>

      <div class="section-block">
        <h3>Static encounters</h3>
        ${staticRows}
      </div>
    `;
  }

  function renderItemPanel() {
    const itemName = state.selectedItem;
    const holders = state.itemMap.get(normalizeKey(itemName)) || [];

    if (!itemName) {
      refs.itemPanel.innerHTML = `
        <div class="empty-panel">
          <h2>Item details</h2>
          <p>Select an item to see which Pokémon can hold it and where they appear.</p>
        </div>
      `;
      return;
    }

    const holderRows = holders.length
      ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Pokémon</th>
                <th>Item note</th>
                <th>Where to find it</th>
              </tr>
            </thead>
            <tbody>
              ${holders
                .map(
                  (entry) => `
                    <tr>
                      <td>
                        <button type="button" class="table-link" data-pokemon-name="${escapeAttribute(entry.pokemon.name)}">
                          ${escapeHtml(entry.pokemon.name)}
                        </button>
                      </td>
                      <td>${escapeHtml(entry.note || 'listed')}</td>
                      <td>${escapeHtml(summarizeAvailabilityForPokemon(entry.pokemon.name))}</td>
                    </tr>
                  `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
      : '<p class="empty-note">No Pokémon in this log are holding that item.</p>';

    refs.itemPanel.innerHTML = `
      <div class="panel-header">
        <div>
          <p class="panel-eyebrow">Item</p>
          <h2>${escapeHtml(itemName)}</h2>
        </div>
        <div class="soft-pill">${holders.length} holder${holders.length === 1 ? '' : 's'}</div>
      </div>
      <p class="panel-copy">Click a Pokémon name to jump to its detailed view.</p>
      ${holderRows}
    `;
  }
})();
