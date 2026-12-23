/* ==========================================================================
   Papan Belajar Bahasa Daerah — Aplikasi Web Interaktif (Vanilla JS)
   Integrasi:
   1. emsifa/api-wilayah-indonesia v2 (primer)
   2. wilayah.id API JSON (cadangan API otomatis)
   3. data/wilayah-fallback.json (cadangan offline lokal)
   4. data/bahasa-daerah.json (katalog profil bahasa & kosakata kurasi)
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_KEY = 'papan_bahasa_state_v1';
  const API_TIMEOUT_MS = 5500;

  const VIEW_TITLES = {
    beranda: 'Beranda',
    wilayah: 'Pemilih Wilayah & Bahasa',
    kosakata: 'Kartu Kosakata',
    latihan: 'Latihan Singkat',
    catatan: 'Catatan Hafalan'
  };

  const QUICK_REGIONS = [
    { label: 'Jawa Barat · Sunda', provinceId: '32', provinceName: 'JAWA BARAT', regencyId: '3273', regencyName: 'KOTA BANDUNG', languageId: 'sunda' },
    { label: 'DI Yogyakarta · Jawa', provinceId: '34', provinceName: 'DI YOGYAKARTA', regencyId: '3471', regencyName: 'KOTA YOGYAKARTA', languageId: 'jawa' },
    { label: 'Bali · Bali', provinceId: '51', provinceName: 'BALI', regencyId: '5171', regencyName: 'KOTA DENPASAR', languageId: 'bali' },
    { label: 'Sumatera Barat · Minang', provinceId: '13', provinceName: 'SUMATERA BARAT', regencyId: '1371', regencyName: 'KOTA PADANG', languageId: 'minangkabau' },
    { label: 'Sulawesi Selatan · Makassar', provinceId: '73', provinceName: 'SULAWESI SELATAN', regencyId: '7371', regencyName: 'KOTA MAKASSAR', languageId: 'makassar' },
    { label: 'DKI Jakarta · Betawi', provinceId: '31', provinceName: 'DKI JAKARTA', regencyId: '3171', regencyName: 'KOTA ADM. JAKARTA SELATAN', languageId: 'betawi' },
    { label: 'Sumatera Utara · Batak Toba', provinceId: '12', provinceName: 'SUMATERA UTARA', regencyId: '1212', regencyName: 'KABUPATEN TOBA', languageId: 'batak-toba' },
    { label: 'Kalimantan Selatan · Banjar', provinceId: '63', provinceName: 'KALIMANTAN SELATAN', regencyId: '6371', regencyName: 'KOTA BANJARMASIN', languageId: 'banjar' },
    { label: 'Aceh · Aceh', provinceId: '11', provinceName: 'ACEH', regencyId: '1171', regencyName: 'KOTA BANDA ACEH', languageId: 'aceh' },
    { label: 'Maluku · Melayu Ambon', provinceId: '81', provinceName: 'MALUKU', regencyId: '8171', regencyName: 'KOTA AMBON', languageId: 'melayu-ambon' }
  ];

  // Minimal in-memory safety net only if local JSON fails (e.g., opened via file://)
  const EMERGENCY_CATALOG = {
    languages: [
      {
        id: 'sunda',
        name: 'Bahasa Sunda',
        iso: 'sun',
        family: 'Austronesia',
        regionSummary: 'Jawa Barat & sebagian Banten.',
        script: 'Aksara Sunda & Latin',
        vitality: 'Aman',
        registerNote: 'Memiliki tingkat tutur Loma (akrab) dan Lemes (hormat).',
        greetingTip: "Gunakan 'Punten' untuk permisi dengan sopan.",
        phrases: [
          {
            id: 'sun-1',
            phrase: 'Sampurasun',
            pronunciation: 'sam-pu-ra-sun',
            meaning: 'Salam hormat / permisi (dijawab: Rampes)',
            level: 'Sopan',
            category: 'Sapaan',
            example: 'Sampurasun, sadayana. Kumaha damang?',
            exampleMeaning: 'Salam hormat, semuanya. Apa kabar?'
          },
          {
            id: 'sun-2',
            phrase: 'Hatur nuhun',
            pronunciation: 'ha-tur nu-hun',
            meaning: 'Terima kasih',
            level: 'Sopan',
            category: 'Terima Kasih & Maaf',
            example: 'Hatur nuhun pisan kana bantosanana.',
            exampleMeaning: 'Terima kasih banyak atas bantuannya.'
          }
        ]
      }
    ],
    provinceLanguageMap: { '32': ['sunda'] },
    regencyPriorityRules: []
  };

  /* ------------------------------------------------------------------------
     State & Persistence
     ------------------------------------------------------------------------ */

  const defaultState = {
    sidebarCollapsed: false,
    activeLanguageId: 'sunda',
    selectedProvince: { id: '32', name: 'JAWA BARAT' },
    selectedRegency: null,
    selectedDistrict: null,
    selectedVillage: null,
    memorizedIds: [],
    bestQuiz: null,
    customNotes: []
  };

  let state = loadState();
  let catalog = null;
  let allPhrases = [];
  let fallbackWilayah = { provinces: [], regencies: {}, districts: {}, villages: {} };

  // Runtime cache for region lists
  const regionCache = {
    provinces: [],
    regencies: new Map(),
    districts: new Map(),
    villages: new Map()
  };

  // Current region API source status: 'loading' | 'emsifa' | 'wilayah' | 'fallback'
  let apiStatus = {
    mode: 'loading',
    label: 'Menghubungkan API wilayah…',
    title: 'Menghubungkan ke API Wilayah Indonesia…',
    detail: 'Mengambil daftar provinsi dari emsifa/api-wilayah-indonesia v2.'
  };

  // Learning UI ephemeral state
  let dailyPhraseIndex = 0;
  let miniQuizState = { question: null, answered: false };
  let quizSession = {
    questions: [],
    currentIndex: 0,
    score: 0,
    answered: false,
    scopeLabel: 'Bahasa Aktif'
  };
  let toastTimer = null;

  /* ------------------------------------------------------------------------
     DOM Helpers
     ------------------------------------------------------------------------ */

  const $ = (id) => document.getElementById(id);

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredCloneFallback(defaultState);
      const parsed = JSON.parse(raw);
      return {
        ...structuredCloneFallback(defaultState),
        ...parsed,
        memorizedIds: Array.isArray(parsed.memorizedIds) ? parsed.memorizedIds : [],
        customNotes: Array.isArray(parsed.customNotes) ? parsed.customNotes : []
      };
    } catch {
      return structuredCloneFallback(defaultState);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage may be unavailable in restricted contexts
    }
  }

  function structuredCloneFallback(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toTitleCase(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/\b([a-z])/g, (m) => m.toUpperCase())
      .replace(/\bDki\b/g, 'DKI')
      .replace(/\bDi\b/g, 'DI')
      .replace(/\bAdm\.\b/g, 'Adm.');
  }

  function showToast(message) {
    const region = $('toastRegion');
    if (!region) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    region.appendChild(el);
    window.clearTimeout(toastTimer);
    setTimeout(() => {
      el.remove();
    }, 2800);
  }

  function normalizeWilayahId(id) {
    return String(id || '').replace(/\./g, '').trim();
  }

  function toWilayahIdFormat(id, level) {
    const clean = normalizeWilayahId(id);
    if (level === 'regencies') return clean.slice(0, 2);
    if (level === 'districts') return `${clean.slice(0, 2)}.${clean.slice(2, 4)}`;
    if (level === 'villages') return `${clean.slice(0, 2)}.${clean.slice(2, 4)}.${clean.slice(4, 6)}`;
    return clean;
  }

  /* ------------------------------------------------------------------------
     Fetch Helpers with Timeout & Automatic Fallback
     ------------------------------------------------------------------------ */

  async function fetchJsonWithTimeout(url, timeoutMs = API_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function setApiStatus(mode, title, detail, pillLabel) {
    apiStatus = { mode, title, detail, label: pillLabel };

    const pill = $('globalSourcePill');
    const pillText = $('globalSourceText');
    const banner = $('apiStatusBanner');
    const bannerTitle = $('apiStatusTitle');
    const bannerDetail = $('apiStatusDetail');
    const dot = $('sidebarApiDot');

    const cls = mode === 'emsifa'
      ? 'is-live'
      : mode === 'wilayah'
        ? 'is-alt'
        : mode === 'fallback'
          ? 'is-fallback'
          : 'is-loading';

    if (pill) {
      pill.className = `source-pill ${cls}`;
      pillText.textContent = pillLabel;
    }
    if (banner) {
      banner.className = `status-banner ${cls}`;
      bannerTitle.textContent = title;
      bannerDetail.textContent = detail;
    }
    if (dot) {
      dot.className = `status-dot ${cls}`;
    }
  }

  async function fetchWilayahLevel(level, parentId = '') {
    // 1. Primary: emsifa API v2
    if (apiStatus.mode !== 'fallback') {
      try {
        const cleanParent = normalizeWilayahId(parentId);
        const emsifaUrl = level === 'provinces'
          ? 'https://www.emsifa.com/api-wilayah-indonesia/v2/provinces.json'
          : `https://www.emsifa.com/api-wilayah-indonesia/v2/${level}/${cleanParent}.json`;
        const data = await fetchJsonWithTimeout(emsifaUrl);
        if (Array.isArray(data) && data.length > 0) {
          if (level === 'provinces' || apiStatus.mode === 'loading') {
            setApiStatus(
              'emsifa',
              'Terhubung ke API Langsung: emsifa v2',
              'Data Provinsi, Kabupaten/Kota, Kecamatan, dan Kelurahan/Desa dimuat langsung dari emsifa/api-wilayah-indonesia v2.',
              'API: emsifa v2'
            );
          }
          return data.map((item) => ({
            id: normalizeWilayahId(item.id),
            name: String(item.name || '').toUpperCase()
          }));
        }
      } catch {
        // Proceed to secondary API
      }

      // 2. Secondary: wilayah.id
      try {
        const wilayahCode = parentId ? toWilayahIdFormat(parentId, level) : '';
        const wilayahUrl = level === 'provinces'
          ? 'https://wilayah.id/api/provinces.json'
          : `https://wilayah.id/api/${level}/${wilayahCode}.json`;
        const payload = await fetchJsonWithTimeout(wilayahUrl);
        const list = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
        if (list.length > 0) {
          setApiStatus(
            'wilayah',
            'Terhubung ke API Alternatif: wilayah.id',
            'Endpoint emsifa v2 sedang lambat atau tidak terjangkau; daftar wilayah dialihkan otomatis ke wilayah.id.',
            'API: wilayah.id'
          );
          return list.map((item) => ({
            id: normalizeWilayahId(item.code || item.id),
            name: String(item.name || '').toUpperCase()
          }));
        }
      } catch {
        // Proceed to local fallback JSON
      }
    }

    // 3. Fallback: local JSON file
    if (level === 'provinces') {
      setApiStatus(
        'fallback',
        'Menggunakan Cadangan Lokal (Offline JSON)',
        'API wilayah eksternal tidak terjangkau (jaringan/CORS atau mode offline). Sistem menampilkan sampel 15 provinsi dari data/wilayah-fallback.json.',
        'Cadangan Lokal'
      );
      return Array.isArray(fallbackWilayah.provinces) ? fallbackWilayah.provinces : [];
    }

    const cleanKey = normalizeWilayahId(parentId);
    const group = fallbackWilayah[level] || {};
    return Array.isArray(group[cleanKey]) ? group[cleanKey] : [];
  }

  /* ------------------------------------------------------------------------
     Catalog & Language Resolution
     ------------------------------------------------------------------------ */

  async function loadLocalDatasets() {
    try {
      const [bahasaData, fallbackData] = await Promise.all([
        fetchJsonWithTimeout('./data/bahasa-daerah.json', 4000),
        fetchJsonWithTimeout('./data/wilayah-fallback.json', 4000)
      ]);
      catalog = bahasaData;
      fallbackWilayah = fallbackData;
    } catch {
      catalog = EMERGENCY_CATALOG;
      fallbackWilayah = {
        provinces: [{ id: '32', name: 'JAWA BARAT' }],
        regencies: { '32': [{ id: '3273', name: 'KOTA BANDUNG' }] },
        districts: {},
        villages: {}
      };
      showToast('Membuka data minimal karena berkas JSON lokal tidak dapat dimuat (gunakan server lokal/Live Server).');
    }

    allPhrases = [];
    for (const lang of catalog.languages) {
      for (const p of lang.phrases) {
        allPhrases.push({
          ...p,
          languageId: lang.id,
          languageName: lang.name
        });
      }
    }

    if (!getLanguageById(state.activeLanguageId)) {
      state.activeLanguageId = catalog.languages[0]?.id || 'sunda';
    }
  }

  function getLanguageById(id) {
    return catalog?.languages?.find((l) => l.id === id) || null;
  }

  function resolveLanguagesForRegion(province, regency) {
    const provId = normalizeWilayahId(province?.id).slice(0, 2);
    const provName = String(province?.name || '').toUpperCase();
    const regName = String(regency?.name || '').toUpperCase();

    let ids = Array.isArray(catalog.provinceLanguageMap?.[provId])
      ? [...catalog.provinceLanguageMap[provId]]
      : [];

    // Backup name-based matching in case of updated province codes
    if (ids.length === 0) {
      if (provName.includes('PAPUA')) ids = ['melayu-papua'];
      else if (provName.includes('MALUKU')) ids = ['melayu-ambon'];
      else if (provName.includes('ACEH')) ids = ['aceh', 'melayu'];
      else if (provName.includes('SUMATERA UTARA')) ids = ['batak-toba', 'melayu'];
      else if (provName.includes('SUMATERA BARAT')) ids = ['minangkabau', 'melayu'];
      else if (provName.includes('JAKARTA')) ids = ['betawi', 'sunda'];
      else if (provName.includes('JAWA BARAT') || provName.includes('BANTEN')) ids = ['sunda', 'betawi', 'jawa'];
      else if (provName.includes('JAWA') || provName.includes('YOGYAKARTA')) ids = ['jawa', 'madura'];
      else if (provName.includes('BALI')) ids = ['bali'];
      else if (provName.includes('NUSA TENGGARA')) ids = ['sasak'];
      else if (provName.includes('KALIMANTAN SELATAN') || provName.includes('KALIMANTAN TIMUR')) ids = ['banjar', 'melayu'];
      else if (provName.includes('SULAWESI')) ids = ['makassar', 'bugis'];
      else ids = ['melayu'];
    }

    let priorityNote = '';
    if (regName && Array.isArray(catalog.regencyPriorityRules)) {
      for (const rule of catalog.regencyPriorityRules) {
        if (rule.keywords.some((kw) => regName.includes(kw))) {
          ids = [rule.languageId, ...ids.filter((id) => id !== rule.languageId)];
          priorityNote = rule.note;
          break;
        }
      }
    }

    const validIds = ids.filter((id) => getLanguageById(id));
    return {
      languageIds: validIds.length ? validIds : [catalog.languages[0].id],
      priorityNote
    };
  }

  /* ------------------------------------------------------------------------
     Navigation & Collapsible Sidebar
     ------------------------------------------------------------------------ */

  function applySidebarState() {
    document.body.classList.toggle('sidebar-collapsed', Boolean(state.sidebarCollapsed));
    const toggleBtn = $('sidebarToggleBtn');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', String(!state.sidebarCollapsed));
      toggleBtn.setAttribute('data-label', state.sidebarCollapsed ? 'Perluas Sidebar' : 'Sembunyikan Sidebar');
    }
  }

  function toggleSidebarCollapse() {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    saveState();
    applySidebarState();
  }

  function setMobileNavOpen(open) {
    document.body.classList.toggle('mobile-nav-open', open);
    const btn = $('mobileMenuBtn');
    if (btn) btn.setAttribute('aria-expanded', String(open));
  }

  function navigateTo(viewId, updateHash = true) {
    const validView = VIEW_TITLES[viewId] ? viewId : 'beranda';

    document.querySelectorAll('.view').forEach((sec) => {
      sec.classList.toggle('is-active', sec.id === `view-${validView}`);
    });

    document.querySelectorAll('.nav-item').forEach((btn) => {
      const isCurrent = btn.dataset.view === validView;
      btn.classList.toggle('is-active', isCurrent);
      if (isCurrent) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    const crumb = $('pageBreadcrumb');
    if (crumb) crumb.textContent = VIEW_TITLES[validView];

    if (updateHash && location.hash !== `#${validView}`) {
      history.replaceState(null, '', `#${validView}`);
    }

    setMobileNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (validView === 'kosakata') renderVocabBoard();
    if (validView === 'catatan') renderNotesView();
    if (validView === 'wilayah') renderLanguageProfile();
  }

  /* ------------------------------------------------------------------------
     Active Region / Language Sync
     ------------------------------------------------------------------------ */

  function getActiveRegionLabel() {
    const prov = state.selectedProvince?.name ? toTitleCase(state.selectedProvince.name) : 'Indonesia';
    const reg = state.selectedRegency?.name ? toTitleCase(state.selectedRegency.name) : '';
    return reg ? `${reg}, ${prov}` : prov;
  }

  function updateGlobalLabels() {
    const lang = getLanguageById(state.activeLanguageId);
    const shortLang = lang ? lang.name.replace(/^Bahasa\s+/i, '') : 'Nusantara';
    const provShort = state.selectedProvince?.name ? toTitleCase(state.selectedProvince.name) : 'Pilih Wilayah';

    $('sidebarActiveRegion').textContent = provShort;
    $('sidebarActiveLanguage').textContent = lang ? lang.name : '—';
    $('topbarActiveLangLabel').textContent = `${provShort} · ${shortLang}`;
    $('mobileRegionPill').textContent = shortLang;

    const totalMemorized = state.memorizedIds.length;
    const totalPhrases = allPhrases.length;
    const pct = totalPhrases ? Math.min(100, Math.round((totalMemorized / totalPhrases) * 100)) : 0;

    $('sidebarSavedCount').textContent = String(totalMemorized);
    $('statTotalLanguages').textContent = String(catalog.languages.length);
    $('statTotalPhrases').textContent = String(totalPhrases);
    $('statMemorizedHero').textContent = String(totalMemorized);

    $('bentoMemorizedCount').textContent = String(totalMemorized);
    $('bentoMemorizedTotal').textContent = `/ ${totalPhrases} frasa hafal`;
    $('bentoProgressFill').style.width = `${pct}%`;
    $('bentoActiveRegion').textContent = provShort;
    $('bentoBestScore').textContent = state.bestQuiz
      ? `${state.bestQuiz.score}/${state.bestQuiz.total}`
      : 'Belum ada';

    const vocabSelect = $('vocabLanguageSelect');
    if (vocabSelect && vocabSelect.value !== '__all__' && vocabSelect.value !== state.activeLanguageId) {
      vocabSelect.value = state.activeLanguageId;
    }

    document.querySelectorAll('.region-chip[data-quick-lang]').forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.quickProv === normalizeWilayahId(state.selectedProvince?.id));
    });
  }

  /* ------------------------------------------------------------------------
     Quick Region Presets (Landing Bento + Wilayah View)
     ------------------------------------------------------------------------ */

  function renderQuickRegionChips() {
    const containers = [$('heroQuickRegions'), $('wilayahQuickRegions')];
    for (const container of containers) {
      if (!container) continue;
      container.innerHTML = '';
      QUICK_REGIONS.forEach((preset) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'region-chip';
        btn.textContent = preset.label;
        btn.dataset.quickProv = preset.provinceId;
        btn.dataset.quickLang = preset.languageId;
        btn.addEventListener('click', () => applyQuickRegion(preset));
        container.appendChild(btn);
      });
    }
  }

  async function applyQuickRegion(preset) {
    state.selectedProvince = { id: preset.provinceId, name: preset.provinceName };
    state.selectedRegency = preset.regencyId ? { id: preset.regencyId, name: preset.regencyName } : null;
    state.selectedDistrict = null;
    state.selectedVillage = null;
    state.activeLanguageId = preset.languageId;
    saveState();

    dailyPhraseIndex = 0;
    updateGlobalLabels();
    renderDailyPhrase();
    renderMiniQuiz();
    renderLanguageProfile();
    renderVocabBoard();

    // Sync dropdowns if already populated
    await syncSelectorsToState();
    showToast(`Wilayah diatur ke ${toTitleCase(preset.provinceName)} (${getLanguageById(preset.languageId)?.name}).`);
  }

  /* ------------------------------------------------------------------------
     Cascading Wilayah Selectors (Provinsi -> Kab/Kota -> Kec -> Kel)
     ------------------------------------------------------------------------ */

  function populateSelect(selectEl, items, placeholder, selectedId = '') {
    selectEl.innerHTML = '';
    const defaultOpt = document.createElement('option');
    defaultOpt.value = '';
    defaultOpt.textContent = placeholder;
    selectEl.appendChild(defaultOpt);

    items.forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = toTitleCase(item.name);
      if (selectedId && normalizeWilayahId(item.id) === normalizeWilayahId(selectedId)) {
        opt.selected = true;
      }
      selectEl.appendChild(opt);
    });
    selectEl.disabled = items.length === 0;
  }

  async function loadProvinces(forceRetry = false) {
    if (forceRetry) {
      apiStatus.mode = 'loading';
      regionCache.provinces = [];
      regionCache.regencies.clear();
      regionCache.districts.clear();
      regionCache.villages.clear();
      setApiStatus(
        'loading',
        'Memuat ulang API Wilayah Indonesia…',
        'Mencoba menghubungi emsifa/api-wilayah-indonesia v2.',
        'Memuat ulang API…'
      );
    }

    const provSelect = $('provinceSelect');
    provSelect.disabled = true;
    provSelect.innerHTML = '<option value="">Memuat daftar provinsi…</option>';

    const provinces = await fetchWilayahLevel('provinces');
    regionCache.provinces = provinces;

    populateSelect(
      provSelect,
      provinces,
      '— Pilih Provinsi —',
      state.selectedProvince?.id || ''
    );

    if (state.selectedProvince?.id) {
      await syncSelectorsToState();
    } else {
      updateSelectionSummary();
    }
  }

  async function loadRegencies(provinceId, preferredId = '') {
    const regSelect = $('regencySelect');
    const distSelect = $('districtSelect');
    const villSelect = $('villageSelect');

    distSelect.innerHTML = '<option value="">Pilih kabupaten/kota terlebih dahulu</option>';
    distSelect.disabled = true;
    villSelect.innerHTML = '<option value="">Pilih kecamatan terlebih dahulu</option>';
    villSelect.disabled = true;
    $('districtCodeTag').textContent = '—';
    $('villageCodeTag').textContent = '—';

    if (!provinceId) {
      regSelect.innerHTML = '<option value="">Pilih provinsi terlebih dahulu</option>';
      regSelect.disabled = true;
      $('regencyCodeTag').textContent = '—';
      return;
    }

    regSelect.disabled = true;
    regSelect.innerHTML = '<option value="">Memuat kabupaten/kota…</option>';

    let items = regionCache.regencies.get(provinceId);
    if (!items) {
      items = await fetchWilayahLevel('regencies', provinceId);
      regionCache.regencies.set(provinceId, items);
    }

    if (items.length === 0) {
      populateSelect(regSelect, [], 'Data kabupaten/kota tidak tersedia pada mode cadangan');
    } else {
      populateSelect(regSelect, items, '— Pilih Kabupaten / Kota —', preferredId);
    }
    $('regencyCodeTag').textContent = preferredId ? normalizeWilayahId(preferredId) : '—';
  }

  async function loadDistricts(regencyId, preferredId = '') {
    const distSelect = $('districtSelect');
    const villSelect = $('villageSelect');
    villSelect.innerHTML = '<option value="">Pilih kecamatan terlebih dahulu</option>';
    villSelect.disabled = true;
    $('villageCodeTag').textContent = '—';

    if (!regencyId) {
      distSelect.innerHTML = '<option value="">Pilih kabupaten/kota terlebih dahulu</option>';
      distSelect.disabled = true;
      $('districtCodeTag').textContent = '—';
      return;
    }

    distSelect.disabled = true;
    distSelect.innerHTML = '<option value="">Memuat kecamatan…</option>';

    let items = regionCache.districts.get(regencyId);
    if (!items) {
      items = await fetchWilayahLevel('districts', regencyId);
      regionCache.districts.set(regencyId, items);
    }

    if (items.length === 0) {
      populateSelect(distSelect, [], 'Data kecamatan tidak tersedia pada sampel cadangan');
    } else {
      populateSelect(distSelect, items, '— Pilih Kecamatan (Opsional) —', preferredId);
    }
    $('districtCodeTag').textContent = preferredId ? normalizeWilayahId(preferredId) : '—';
  }

  async function loadVillages(districtId, preferredId = '') {
    const villSelect = $('villageSelect');
    if (!districtId) {
      villSelect.innerHTML = '<option value="">Pilih kecamatan terlebih dahulu</option>';
      villSelect.disabled = true;
      $('villageCodeTag').textContent = '—';
      return;
    }

    villSelect.disabled = true;
    villSelect.innerHTML = '<option value="">Memuat kelurahan/desa…</option>';

    let items = regionCache.villages.get(districtId);
    if (!items) {
      items = await fetchWilayahLevel('villages', districtId);
      regionCache.villages.set(districtId, items);
    }

    if (items.length === 0) {
      populateSelect(villSelect, [], 'Data kelurahan/desa tidak tersedia pada sampel cadangan');
    } else {
      populateSelect(villSelect, items, '— Pilih Kelurahan/Desa (Opsional) —', preferredId);
    }
    $('villageCodeTag').textContent = preferredId ? normalizeWilayahId(preferredId) : '—';
  }

  async function syncSelectorsToState() {
    const provId = normalizeWilayahId(state.selectedProvince?.id);
    if (!provId) return;

    const provSelect = $('provinceSelect');
    if (provSelect.options.length > 1) {
      provSelect.value = provId;
    }
    $('provinceCodeTag').textContent = provId;

    await loadRegencies(provId, state.selectedRegency?.id || '');

    if (state.selectedRegency?.id) {
      await loadDistricts(normalizeWilayahId(state.selectedRegency.id), state.selectedDistrict?.id || '');
    }
    if (state.selectedDistrict?.id) {
      await loadVillages(normalizeWilayahId(state.selectedDistrict.id), state.selectedVillage?.id || '');
    }

    updateSelectionSummary();
  }

  function updateSelectionSummary() {
    const parts = [];
    if (state.selectedVillage?.name) parts.push(`Kel/Desa ${toTitleCase(state.selectedVillage.name)}`);
    if (state.selectedDistrict?.name) parts.push(`Kec. ${toTitleCase(state.selectedDistrict.name)}`);
    if (state.selectedRegency?.name) parts.push(toTitleCase(state.selectedRegency.name));
    if (state.selectedProvince?.name) parts.push(`Prov. ${toTitleCase(state.selectedProvince.name)}`);

    $('selectionPathText').textContent = parts.length > 0 ? parts.join(', ') : 'Belum ada wilayah dipilih';
    $('provinceCodeTag').textContent = state.selectedProvince?.id || '—';
    $('regencyCodeTag').textContent = state.selectedRegency?.id || '—';
    $('districtCodeTag').textContent = state.selectedDistrict?.id || '—';
    $('villageCodeTag').textContent = state.selectedVillage?.id || '—';
  }

  function renderLanguageProfile() {
    const { languageIds, priorityNote } = resolveLanguagesForRegion(state.selectedProvince, state.selectedRegency);
    if (!languageIds.includes(state.activeLanguageId)) {
      state.activeLanguageId = languageIds[0];
      saveState();
    }

    const lang = getLanguageById(state.activeLanguageId) || catalog.languages[0];
    if (!lang) return;

    $('profileLangName').textContent = lang.name;
    $('profileIsoCode').textContent = `ISO: ${lang.iso}`;
    $('profileFamily').textContent = lang.family;
    $('profileScript').textContent = lang.script;
    $('profileSpread').textContent = lang.regionSummary;
    $('profileVitality').textContent = lang.vitality;
    $('profileRegisterNote').textContent = lang.registerNote;
    $('profileGreetingTip').textContent = `Tips sapaan: ${lang.greetingTip}`;

    // Real Wikimedia cultural thumbnail with clean error fallback
    const thumbWrap = $('profileThumbWrap');
    const thumbImg = $('profileThumbImg');
    if (lang.imageUrl) {
      thumbWrap.hidden = false;
      thumbImg.alt = lang.imageAlt || `Ilustrasi budaya ${lang.name}`;
      thumbImg.onerror = () => {
        thumbWrap.hidden = true;
      };
      if (thumbImg.src !== lang.imageUrl) {
        thumbImg.src = lang.imageUrl;
      }
    } else {
      thumbWrap.hidden = true;
    }

    // Alternate languages in the same province
    const altBar = $('altLangBar');
    const altChips = $('altLangChips');
    if (languageIds.length > 1) {
      altBar.hidden = false;
      altChips.innerHTML = '';
      languageIds.forEach((id) => {
        const item = getLanguageById(id);
        if (!item) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `region-chip${id === state.activeLanguageId ? ' is-active' : ''}`;
        btn.textContent = item.name;
        btn.addEventListener('click', () => {
          state.activeLanguageId = id;
          saveState();
          dailyPhraseIndex = 0;
          updateGlobalLabels();
          renderLanguageProfile();
          renderDailyPhrase();
          renderMiniQuiz();
        });
        altChips.appendChild(btn);
      });
    } else {
      altBar.hidden = true;
    }

    // Regency-specific linguistic note
    const regNoteEl = $('regencyPriorityNote');
    if (priorityNote) {
      regNoteEl.hidden = false;
      regNoteEl.textContent = priorityNote;
    } else {
      regNoteEl.hidden = true;
    }

    // Preview first 4 phrases
    const previewList = $('profilePreviewList');
    previewList.innerHTML = '';
    lang.phrases.slice(0, 4).forEach((p) => {
      const li = document.createElement('li');
      li.innerHTML = `<strong>${escapeHtml(p.phrase)}</strong><span>${escapeHtml(p.meaning)}</span>`;
      previewList.appendChild(li);
    });

    updateGlobalLabels();
  }

  /* ------------------------------------------------------------------------
     Daily Phrase Bento Card
     ------------------------------------------------------------------------ */

  function getCurrentDailyPhrase() {
    const lang = getLanguageById(state.activeLanguageId) || catalog.languages[0];
    if (!lang || !lang.phrases.length) return null;
    const p = lang.phrases[dailyPhraseIndex % lang.phrases.length];
    return { ...p, languageId: lang.id, languageName: lang.name };
  }

  function renderDailyPhrase() {
    const item = getCurrentDailyPhrase();
    if (!item) return;

    const isMemorized = state.memorizedIds.includes(item.id);
    $('dailyLangTag').textContent = item.languageName;
    $('dailyLevelTag').textContent = item.level;
    $('dailyCatTag').textContent = item.category;
    $('dailyPhraseText').textContent = item.phrase;
    $('dailyPronunciation').textContent = `/${item.pronunciation}/`;
    $('dailyMeaning').textContent = item.meaning;
    $('dailyExample').textContent = `“${item.example}”`;
    $('dailyExampleMeaning').textContent = `Artinya: ${item.exampleMeaning}`;

    const memBtn = $('dailyMemorizeBtn');
    memBtn.textContent = isMemorized ? 'Sudah Hafal ✓' : 'Tandai Hafal';
    memBtn.classList.toggle('btn-primary', !isMemorized);
    memBtn.classList.toggle('btn-secondary', isMemorized);
  }

  /* ------------------------------------------------------------------------
     Speech & Clipboard Utilities
     ------------------------------------------------------------------------ */

  function speakPhrase(text) {
    if (!('speechSynthesis' in window)) {
      showToast('Fitur suara tidak didukung di peramban ini.');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'id-ID';
      utterance.rate = 0.88;
      window.speechSynthesis.speak(utterance);
      showToast(`Memutar pelafalan: “${text}”`);
    } catch {
      showToast('Tidak dapat memutar audio saat ini.');
    }
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(`Disalin: “${text}”`);
    } catch {
      showToast('Gagal menyalin teks.');
    }
  }

  function toggleMemorized(phraseId) {
    const idx = state.memorizedIds.indexOf(phraseId);
    if (idx === -1) {
      state.memorizedIds.push(phraseId);
      showToast('Frasa ditandai hafal & disimpan lokal.');
    } else {
      state.memorizedIds.splice(idx, 1);
      showToast('Tanda hafal dihapus.');
    }
    saveState();
    updateGlobalLabels();
    renderDailyPhrase();
    renderVocabBoard();
    renderNotesView();
  }

  /* ------------------------------------------------------------------------
     Mini Quiz (Landing Bento Card)
     ------------------------------------------------------------------------ */

  function buildQuestionFromPool(pool, excludeId = '') {
    if (pool.length < 1) return null;
    const candidates = pool.filter((p) => p.id !== excludeId);
    const target = (candidates.length ? candidates : pool)[Math.floor(Math.random() * (candidates.length || pool.length))];

    const distractorsPool = allPhrases.filter((p) => p.id !== target.id && p.meaning !== target.meaning);
    const shuffledDistractors = shuffle(distractorsPool).slice(0, 3);
    const options = shuffle([target, ...shuffledDistractors]).map((p) => ({
      text: p.meaning,
      isCorrect: p.id === target.id
    }));

    return {
      id: target.id,
      phrase: target.phrase,
      pronunciation: target.pronunciation,
      meaning: target.meaning,
      level: target.level,
      languageName: target.languageName,
      example: target.example,
      options
    };
  }

  function shuffle(list) {
    const arr = [...list];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function renderMiniQuiz() {
    const lang = getLanguageById(state.activeLanguageId) || catalog.languages[0];
    const pool = lang?.phrases?.length
      ? lang.phrases.map((p) => ({ ...p, languageId: lang.id, languageName: lang.name }))
      : allPhrases;

    const q = buildQuestionFromPool(pool, miniQuizState.question?.id || '');
    miniQuizState = { question: q, answered: false };
    if (!q) return;

    $('miniQuizMeta').textContent = `${q.languageName} · Pilihan Ganda`;
    $('miniQuizTerm').textContent = q.phrase;
    $('miniQuizFeedback').textContent = '';
    $('miniQuizFeedback').className = 'mini-quiz-feedback';

    const optsWrap = $('miniQuizOptions');
    optsWrap.innerHTML = '';

    q.options.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-opt';
      btn.textContent = opt.text;
      btn.addEventListener('click', () => {
        if (miniQuizState.answered) return;
        miniQuizState.answered = true;
        const buttons = optsWrap.querySelectorAll('.mini-opt');
        buttons.forEach((b, i) => {
          b.disabled = true;
          if (q.options[i].isCorrect) b.classList.add('is-correct');
          else if (b === btn && !opt.isCorrect) b.classList.add('is-wrong');
        });
        const fb = $('miniQuizFeedback');
        if (opt.isCorrect) {
          fb.className = 'mini-quiz-feedback is-correct';
          fb.textContent = `Benar! “${q.phrase}” artinya ${q.meaning}.`;
        } else {
          fb.className = 'mini-quiz-feedback is-wrong';
          fb.textContent = `Kurang tepat. Arti yang benar: ${q.meaning}.`;
        }
      });
      optsWrap.appendChild(btn);
    });
  }

  /* ------------------------------------------------------------------------
     View 3: Kartu Kosakata
     ------------------------------------------------------------------------ */

  function populateVocabSelects() {
    const langSelect = $('vocabLanguageSelect');
    langSelect.innerHTML = '';

    const allOpt = document.createElement('option');
    allOpt.value = '__all__';
    allOpt.textContent = 'Semua Bahasa Daerah';
    langSelect.appendChild(allOpt);

    catalog.languages.forEach((lang) => {
      const opt = document.createElement('option');
      opt.value = lang.id;
      opt.textContent = `${lang.name} (${lang.phrases.length})`;
      langSelect.appendChild(opt);
    });
    langSelect.value = state.activeLanguageId;

    const categories = Array.from(new Set(allPhrases.map((p) => p.category))).sort();
    const catSelect = $('vocabCategoryFilter');
    catSelect.innerHTML = '<option value="all">Semua Kategori</option>';
    categories.forEach((cat) => {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      catSelect.appendChild(opt);
    });
  }

  function renderVocabBoard() {
    const selectedLang = $('vocabLanguageSelect').value || state.activeLanguageId;
    const query = $('vocabSearchInput').value.trim().toLowerCase();
    const levelFilter = $('vocabLevelFilter').value;
    const categoryFilter = $('vocabCategoryFilter').value;
    const statusFilter = $('vocabStatusFilter').value;

    let pool = selectedLang === '__all__'
      ? allPhrases
      : allPhrases.filter((p) => p.languageId === selectedLang);

    pool = pool.filter((p) => {
      if (levelFilter !== 'all' && p.level !== levelFilter) return false;
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      const isMem = state.memorizedIds.includes(p.id);
      if (statusFilter === 'memorized' && !isMem) return false;
      if (statusFilter === 'unmemorized' && isMem) return false;
      if (query) {
        const hay = `${p.phrase} ${p.meaning} ${p.example} ${p.languageName} ${p.category}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    $('vocabResultSummary').textContent = `Menampilkan ${pool.length} kartu kosakata`;
    const activeLangObj = selectedLang !== '__all__' ? getLanguageById(selectedLang) : null;
    $('vocabActiveTip').textContent = activeLangObj ? `Tips: ${activeLangObj.greetingTip}` : '';

    const grid = $('vocabGrid');
    const empty = $('vocabEmptyState');
    grid.innerHTML = '';

    if (pool.length === 0) {
      empty.hidden = false;
      return;
    }
    empty.hidden = true;

    pool.forEach((item) => {
      const isMem = state.memorizedIds.includes(item.id);
      const card = document.createElement('article');
      card.className = `vocab-card${isMem ? ' is-memorized' : ''}`;
      card.innerHTML = `
        <div class="vocab-card-head">
          <div class="phrase-meta-row">
            <span class="tag tag-lang">${escapeHtml(item.languageName)}</span>
            <span class="tag tag-level">${escapeHtml(item.level)}</span>
          </div>
          <span class="tag tag-cat">${escapeHtml(item.category)}</span>
        </div>
        <h3 class="vocab-card-phrase">${escapeHtml(item.phrase)}</h3>
        <p class="vocab-card-pron">/${escapeHtml(item.pronunciation)}/</p>
        <p class="vocab-card-meaning">${escapeHtml(item.meaning)}</p>
        <div class="vocab-card-example">
          <p>“${escapeHtml(item.example)}”</p>
          <small>${escapeHtml(item.exampleMeaning)}</small>
        </div>
        <div class="vocab-card-actions">
          <button type="button" class="card-action-btn" data-action="speak" aria-label="Dengarkan ${escapeHtml(item.phrase)}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M11 5L6 9H2v6h4l5 4V5z"/>
              <path d="M15.5 8.5a5 5 0 0 1 0 7"/>
            </svg>
            Audio
          </button>
          <button type="button" class="card-action-btn" data-action="copy" aria-label="Salin ${escapeHtml(item.phrase)}">
            Salin
          </button>
          <button type="button" class="card-action-btn btn-grow${isMem ? ' is-memorized' : ''}" data-action="memorize">
            ${isMem ? 'Hafal ✓' : 'Tandai Hafal'}
          </button>
        </div>
      `;

      card.querySelector('[data-action="speak"]').addEventListener('click', () => speakPhrase(item.phrase));
      card.querySelector('[data-action="copy"]').addEventListener('click', () => copyText(`${item.phrase} — ${item.meaning}`));
      card.querySelector('[data-action="memorize"]').addEventListener('click', () => toggleMemorized(item.id));
      grid.appendChild(card);
    });
  }

  /* ------------------------------------------------------------------------
     View 4: Latihan Singkat (Full Quiz)
     ------------------------------------------------------------------------ */

  function startQuiz() {
    const scope = $('quizScopeSelect').value;
    const count = parseInt($('quizCountSelect').value, 10) || 5;
    const activeLang = getLanguageById(state.activeLanguageId);

    let pool = scope === 'active' && activeLang
      ? activeLang.phrases.map((p) => ({ ...p, languageId: activeLang.id, languageName: activeLang.name }))
      : allPhrases;

    if (pool.length < count) {
      // Top up with neighboring phrases if active language has fewer than requested count
      const extra = allPhrases.filter((p) => !pool.some((x) => x.id === p.id));
      pool = [...pool, ...shuffle(extra).slice(0, count - pool.length)];
    }

    const picked = shuffle(pool).slice(0, count);
    const questions = picked.map((target) => {
      const distractors = shuffle(allPhrases.filter((p) => p.id !== target.id && p.meaning !== target.meaning)).slice(0, 3);
      return {
        ...target,
        options: shuffle([target, ...distractors]).map((o) => ({
          text: o.meaning,
          isCorrect: o.id === target.id
        }))
      };
    });

    quizSession = {
      questions,
      currentIndex: 0,
      score: 0,
      answered: false,
      scopeLabel: scope === 'active' && activeLang ? activeLang.name : 'Lintas Daerah'
    };

    $('quizSetupPanel').hidden = true;
    $('quizSummary').hidden = true;
    $('quizStage').hidden = false;
    renderQuizQuestion();
  }

  function renderQuizQuestion() {
    const q = quizSession.questions[quizSession.currentIndex];
    const total = quizSession.questions.length;
    const num = quizSession.currentIndex + 1;
    quizSession.answered = false;

    $('quizProgressLabel').textContent = `Soal ${num} dari ${total}`;
    $('quizScoreLive').textContent = `Skor: ${quizSession.score}`;
    $('quizProgressBar').style.width = `${Math.round((num / total) * 100)}%`;

    $('quizLangTag').textContent = q.languageName;
    $('quizLevelTag').textContent = q.level;
    $('quizTerm').textContent = q.phrase;
    $('quizPron').textContent = `/${q.pronunciation}/`;
    $('quizExplanation').hidden = true;
    $('nextQuizBtn').disabled = true;
    $('nextQuizBtn').textContent = num === total ? 'Lihat Hasil →' : 'Lanjut Soal →';

    const wrap = $('quizOptions');
    wrap.innerHTML = '';

    q.options.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-opt-btn';
      btn.textContent = opt.text;
      btn.addEventListener('click', () => {
        if (quizSession.answered) return;
        quizSession.answered = true;

        if (opt.isCorrect) quizSession.score += 1;
        $('quizScoreLive').textContent = `Skor: ${quizSession.score}`;

        wrap.querySelectorAll('.quiz-opt-btn').forEach((b, i) => {
          b.disabled = true;
          if (q.options[i].isCorrect) b.classList.add('is-correct');
          else if (b === btn && !opt.isCorrect) b.classList.add('is-wrong');
        });

        const exp = $('quizExplanation');
        exp.hidden = false;
        exp.className = `quiz-explanation ${opt.isCorrect ? 'is-correct' : 'is-wrong'}`;
        $('quizFeedbackTitle').textContent = opt.isCorrect ? 'Jawaban tepat!' : 'Belum tepat';
        $('quizFeedbackDetail').textContent = `“${q.phrase}” berarti ${q.meaning}. Contoh: ${q.example}`;
        $('nextQuizBtn').disabled = false;
      });
      wrap.appendChild(btn);
    });
  }

  function finishQuiz() {
    const total = quizSession.questions.length;
    const score = quizSession.score;
    const ratio = score / total;

    if (!state.bestQuiz || (score / total) >= (state.bestQuiz.score / state.bestQuiz.total)) {
      state.bestQuiz = { score, total, scopeLabel: quizSession.scopeLabel };
      saveState();
      updateGlobalLabels();
    }

    $('quizStage').hidden = true;
    $('quizSummary').hidden = false;
    $('quizSummaryScore').textContent = `${score} / ${total}`;

    let remark = 'Bagus untuk pemanasan! Ulangi kartu kosakata lalu coba lagi.';
    if (ratio === 1) remark = 'Sempurna! Semua ungkapan berhasil kamu tebak dengan tepat.';
    else if (ratio >= 0.7) remark = 'Mantap! Pemahamanmu tentang kosakata ini sudah sangat baik.';

    $('quizSummaryRemark').textContent = `${remark} (${quizSession.scopeLabel})`;
  }

  /* ------------------------------------------------------------------------
     View 5: Catatan Hafalan & Catatan Pribadi
     ------------------------------------------------------------------------ */

  function renderNotesView() {
    const memorizedPhrases = allPhrases.filter((p) => state.memorizedIds.includes(p.id));
    $('notesMemorizedCount').textContent = String(memorizedPhrases.length);
    $('notesBestScorePill').textContent = state.bestQuiz
      ? `Skor terbaik: ${state.bestQuiz.score}/${state.bestQuiz.total}`
      : 'Skor terbaik: —';

    // Per-language progress bars (only top active + those with progress)
    const progWrap = $('langProgressList');
    progWrap.innerHTML = '';
    const langsToShow = catalog.languages
      .map((l) => {
        const done = l.phrases.filter((p) => state.memorizedIds.includes(p.id)).length;
        return { name: l.name.replace(/^Bahasa\s+/i, ''), id: l.id, done, total: l.phrases.length };
      })
      .filter((x) => x.done > 0 || x.id === state.activeLanguageId)
      .slice(0, 6);

    langsToShow.forEach((row) => {
      const pct = row.total ? Math.round((row.done / row.total) * 100) : 0;
      const el = document.createElement('div');
      el.className = 'lang-prog-item';
      el.innerHTML = `
        <strong>${escapeHtml(row.name)}</strong>
        <div class="mini-track"><div style="width:${pct}%"></div></div>
        <span>${row.done}/${row.total}</span>
      `;
      progWrap.appendChild(el);
    });

    // Saved phrases list
    const listWrap = $('savedPhraseList');
    const empty = $('savedEmptyState');
    listWrap.innerHTML = '';

    if (memorizedPhrases.length === 0) {
      empty.hidden = false;
    } else {
      empty.hidden = true;
      memorizedPhrases.forEach((p) => {
        const item = document.createElement('div');
        item.className = 'saved-item';
        item.innerHTML = `
          <div>
            <strong>${escapeHtml(p.phrase)}</strong>
            <small>${escapeHtml(p.meaning)} · ${escapeHtml(p.languageName)}</small>
          </div>
          <button type="button" class="btn btn-secondary btn-sm">Batal</button>
        `;
        item.querySelector('button').addEventListener('click', () => toggleMemorized(p.id));
        listWrap.appendChild(item);
      });
    }

    // Custom personal notes
    const notesWrap = $('customNotesList');
    notesWrap.innerHTML = '';
    if (state.customNotes.length === 0) {
      const hint = document.createElement('p');
      hint.className = 'panel-hint';
      hint.textContent = 'Belum ada catatan pribadi yang ditambahkan.';
      notesWrap.appendChild(hint);
    } else {
      state.customNotes.forEach((note) => {
        const card = document.createElement('div');
        card.className = 'custom-note-card';
        card.innerHTML = `
          <div>
            <strong>${escapeHtml(note.phrase)}</strong>
            <p>${escapeHtml(note.meaning)}</p>
            <small>${escapeHtml(note.region || 'Umum')} · ${escapeHtml(note.level)}</small>
          </div>
          <button type="button" class="icon-trash-btn" aria-label="Hapus catatan ${escapeHtml(note.phrase)}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>
            </svg>
          </button>
        `;
        card.querySelector('button').addEventListener('click', () => {
          state.customNotes = state.customNotes.filter((n) => n.id !== note.id);
          saveState();
          renderNotesView();
          showToast('Catatan pribadi dihapus.');
        });
        notesWrap.appendChild(card);
      });
    }
  }

  function exportNotesAsJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      activeRegion: getActiveRegionLabel(),
      activeLanguage: getLanguageById(state.activeLanguageId)?.name || '',
      bestQuiz: state.bestQuiz,
      memorizedPhrases: allPhrases
        .filter((p) => state.memorizedIds.includes(p.id))
        .map(({ phrase, meaning, languageName, level }) => ({ phrase, meaning, languageName, level })),
      customNotes: state.customNotes
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'catatan-bahasa-daerah.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Catatan berhasil diekspor sebagai JSON.');
  }

  /* ------------------------------------------------------------------------
     Event Wiring
     ------------------------------------------------------------------------ */

  function bindEvents() {
    // Sidebar controls
    $('sidebarToggleBtn').addEventListener('click', toggleSidebarCollapse);
    $('brandHomeBtn').addEventListener('click', () => navigateTo('beranda'));
    $('sidebarRegionBtn').addEventListener('click', () => navigateTo('wilayah'));
    $('topbarRegionBtn').addEventListener('click', () => navigateTo('wilayah'));
    $('mobileRegionPill').addEventListener('click', () => navigateTo('wilayah'));

    $('mobileMenuBtn').addEventListener('click', () => {
      setMobileNavOpen(!document.body.classList.contains('mobile-nav-open'));
    });
    $('sidebarBackdrop').addEventListener('click', () => setMobileNavOpen(false));

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => navigateTo(btn.dataset.view));
    });

    document.querySelectorAll('[data-goto]').forEach((btn) => {
      btn.addEventListener('click', () => navigateTo(btn.dataset.goto));
    });

    // Hero archive image graceful error fallback
    const heroImg = $('heroArchiveImg');
    if (heroImg) {
      heroImg.addEventListener('error', () => {
        heroImg.hidden = true;
        const fallback = heroImg.nextElementSibling;
        if (fallback) fallback.hidden = false;
        $('heroArchiveCaption').textContent = 'Papan Belajar Bahasa Daerah — Arsip Edukasi Nusantara.';
      });
    }

    // Daily phrase bento controls
    $('dailyNextBtn').addEventListener('click', () => {
      dailyPhraseIndex += 1;
      renderDailyPhrase();
    });
    $('dailyMemorizeBtn').addEventListener('click', () => {
      const current = getCurrentDailyPhrase();
      if (current) toggleMemorized(current.id);
    });
    $('dailySpeakBtn').addEventListener('click', () => {
      const current = getCurrentDailyPhrase();
      if (current) speakPhrase(current.phrase);
    });

    // Mini quiz next
    $('miniQuizNextBtn').addEventListener('click', renderMiniQuiz);

    // Retry API button
    $('retryApiBtn').addEventListener('click', () => loadProvinces(true));

    // Cascading region selectors
    $('provinceSelect').addEventListener('change', async (e) => {
      const id = normalizeWilayahId(e.target.value);
      if (!id) {
        state.selectedProvince = null;
        state.selectedRegency = null;
        state.selectedDistrict = null;
        state.selectedVillage = null;
        await loadRegencies('');
        updateSelectionSummary();
        saveState();
        return;
      }
      const name = e.target.options[e.target.selectedIndex].text.toUpperCase();
      state.selectedProvince = { id, name };
      state.selectedRegency = null;
      state.selectedDistrict = null;
      state.selectedVillage = null;
      const resolved = resolveLanguagesForRegion(state.selectedProvince, null);
      state.activeLanguageId = resolved.languageIds[0];
      dailyPhraseIndex = 0;
      saveState();

      await loadRegencies(id);
      updateSelectionSummary();
      renderLanguageProfile();
      renderDailyPhrase();
      renderMiniQuiz();
    });

    $('regencySelect').addEventListener('change', async (e) => {
      const id = normalizeWilayahId(e.target.value);
      state.selectedDistrict = null;
      state.selectedVillage = null;
      if (!id) {
        state.selectedRegency = null;
        await loadDistricts('');
      } else {
        const name = e.target.options[e.target.selectedIndex].text.toUpperCase();
        state.selectedRegency = { id, name };
        const resolved = resolveLanguagesForRegion(state.selectedProvince, state.selectedRegency);
        state.activeLanguageId = resolved.languageIds[0];
        await loadDistricts(id);
      }
      saveState();
      updateSelectionSummary();
      renderLanguageProfile();
      renderDailyPhrase();
      renderMiniQuiz();
    });

    $('districtSelect').addEventListener('change', async (e) => {
      const id = normalizeWilayahId(e.target.value);
      state.selectedVillage = null;
      if (!id) {
        state.selectedDistrict = null;
        await loadVillages('');
      } else {
        const name = e.target.options[e.target.selectedIndex].text.toUpperCase();
        state.selectedDistrict = { id, name };
        await loadVillages(id);
      }
      saveState();
      updateSelectionSummary();
    });

    $('villageSelect').addEventListener('change', (e) => {
      const id = normalizeWilayahId(e.target.value);
      if (!id) {
        state.selectedVillage = null;
      } else {
        const name = e.target.options[e.target.selectedIndex].text.toUpperCase();
        state.selectedVillage = { id, name };
      }
      saveState();
      updateSelectionSummary();
    });

    // Vocabulary filters
    $('vocabLanguageSelect').addEventListener('change', (e) => {
      if (e.target.value !== '__all__') {
        state.activeLanguageId = e.target.value;
        saveState();
        updateGlobalLabels();
        renderDailyPhrase();
      }
      renderVocabBoard();
    });
    ['vocabSearchInput', 'vocabLevelFilter', 'vocabCategoryFilter', 'vocabStatusFilter'].forEach((id) => {
      $(id).addEventListener(id === 'vocabSearchInput' ? 'input' : 'change', renderVocabBoard);
    });
    $('resetVocabFiltersBtn').addEventListener('click', () => {
      $('vocabSearchInput').value = '';
      $('vocabLevelFilter').value = 'all';
      $('vocabCategoryFilter').value = 'all';
      $('vocabStatusFilter').value = 'all';
      renderVocabBoard();
    });

    // Full quiz
    $('startQuizBtn').addEventListener('click', startQuiz);
    $('retryQuizBtn').addEventListener('click', startQuiz);
    $('quitQuizBtn').addEventListener('click', () => {
      $('quizStage').hidden = true;
      $('quizSummary').hidden = true;
      $('quizSetupPanel').hidden = false;
    });
    $('nextQuizBtn').addEventListener('click', () => {
      if (quizSession.currentIndex + 1 < quizSession.questions.length) {
        quizSession.currentIndex += 1;
        renderQuizQuestion();
      } else {
        finishQuiz();
      }
    });

    // Personal notes form & reset
    $('customNoteForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const phrase = $('notePhraseInput').value.trim();
      const meaning = $('noteMeaningInput').value.trim();
      const region = $('noteRegionInput').value.trim();
      const level = $('noteLevelInput').value;

      if (!phrase || !meaning) {
        showToast('Mohon isi frasa daerah dan artinya terlebih dahulu.');
        return;
      }

      state.customNotes.unshift({
        id: `note-${Date.now()}`,
        phrase,
        meaning,
        region,
        level
      });
      saveState();
      e.target.reset();
      renderNotesView();
      showToast('Catatan baru tersimpan di peramban.');
    });

    $('exportNotesBtn').addEventListener('click', exportNotesAsJson);

    $('resetProgressTriggerBtn').addEventListener('click', () => {
      $('resetConfirmBar').hidden = false;
    });
    $('cancelResetBtn').addEventListener('click', () => {
      $('resetConfirmBar').hidden = true;
    });
    $('confirmResetBtn').addEventListener('click', () => {
      state.memorizedIds = [];
      state.bestQuiz = null;
      state.customNotes = [];
      saveState();
      $('resetConfirmBar').hidden = true;
      updateGlobalLabels();
      renderDailyPhrase();
      renderVocabBoard();
      renderNotesView();
      showToast('Progres lokal telah direset.');
    });
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */

  async function init() {
    applySidebarState();
    bindEvents();
    await loadLocalDatasets();

    populateVocabSelects();
    renderQuickRegionChips();
    updateGlobalLabels();
    renderLanguageProfile();
    renderDailyPhrase();
    renderMiniQuiz();
    renderVocabBoard();
    renderNotesView();

    const hashView = location.hash.replace('#', '');
    if (VIEW_TITLES[hashView]) {
      navigateTo(hashView, false);
    }

    // Load real Indonesian administrative API in background without blocking initial paint
    await loadProvinces(false);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
