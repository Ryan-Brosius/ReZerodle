/* ==========================================================================
   ReZerodle: game logic, persistence (localStorage), stats & sharing
   ========================================================================== */
(() => {
    'use strict';

    const CD = new CharacterData();
    const PUZZLE = CD.getPuzzleNumber();
    const ANSWER = CD.getDailyCharacter();
    const STORE_KEY = 'rezerodle:v1';
    const FLIP_STAGGER = 260;   // ms between tile flips
    const FLIP_TIME = 600;      // ms per flip (matches CSS)

    // Order of attribute columns on the board (keys used by CharacterData)
    const COLUMNS = ['Gender', 'Race', 'Height', 'Age', 'Afiliation', 'Elemental Affinity', 'Divine Protection', 'Authority'];
    const ARROW_FOR = { Height: 'HeightArrow', Age: 'AgeArrow' };

    // ---------- DOM ----------
    const $ = (id) => document.getElementById(id);
    const input = $('search-input');
    const optionsEl = $('options');
    const rowsEl = $('rows');

    // ---------- Persistence ----------
    const defaultStore = () => ({
        stats: { played: 0, wins: 0, currentStreak: 0, maxStreak: 0, lastWinDay: null, totalGuesses: 0, bestSolve: null, dist: {} },
        history: {},             // puzzleNumber -> { guesses, won, answer }
        today: { day: PUZZLE, guesses: [] }
    });

    function loadStore() {
        let s;
        try { s = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { s = null; }
        const d = defaultStore();
        if (!s || typeof s !== 'object') return d;
        s.stats = Object.assign(d.stats, s.stats || {});
        s.history = s.history || {};
        if (!s.today || s.today.day !== PUZZLE) s.today = d.today;   // new day → fresh board
        // Streak breaks if yesterday's puzzle wasn't solved
        if (s.stats.lastWinDay !== null && s.stats.lastWinDay < PUZZLE - 1) s.stats.currentStreak = 0;
        return s;
    }

    function saveStore() {
        // Keep history bounded
        const days = Object.keys(store.history).map(Number).sort((a, b) => a - b);
        while (days.length > 120) delete store.history[days.shift()];
        try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch { /* storage full / disabled */ }
    }

    const store = loadStore();
    saveStore();

    const isSolved = () => store.today.guesses.includes(ANSWER);

    // ---------- Helpers ----------
    const portrait = (name) => 'img/Character-Portraits/' + encodeURIComponent(name) + '.png';
    const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

    function toast(msg) {
        const t = $('toast');
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(toast._t);
        toast._t = setTimeout(() => t.classList.remove('show'), 2200);
    }

    function pop(el) {
        el.classList.remove('pop');
        void el.offsetWidth;
        el.classList.add('pop');
    }

    // ---------- Header chips ----------
    function renderChips(animate) {
        const s = store.stats;
        $('chip-streak').textContent = s.currentStreak;
        $('chip-best').textContent = s.maxStreak;
        $('chip-day').textContent = '#' + PUZZLE;
        $('chip-guesses').textContent = store.today.guesses.length;
        if (animate) pop($('chip-guesses').parentElement);
    }

    // ---------- Search / autocomplete ----------
    let matches = [];
    let activeIndex = -1;

    function search(q) {
        q = q.trim().toLowerCase();
        if (!q) return [];
        const guessed = new Set(store.today.guesses);
        return CD.loadCharacters()
            .filter((name) => !guessed.has(name))
            .map((name) => {
                const lower = name.toLowerCase();
                let idx = -1;
                if (lower.startsWith(q)) idx = 0;
                else {
                    let pos = 0;
                    for (const word of lower.split(' ')) {
                        if (word.startsWith(q)) { idx = pos; break; }
                        pos += word.length + 1;
                    }
                }
                return { name, idx };
            })
            .filter((m) => m.idx !== -1)
            .sort((a, b) => a.idx - b.idx || a.name.localeCompare(b.name));
    }

    function renderOptions() {
        const q = input.value.trim();
        matches = search(q);
        activeIndex = matches.length ? 0 : -1;
        optionsEl.innerHTML = '';

        if (!q) return closeOptions();

        if (!matches.length) {
            const li = document.createElement('li');
            li.className = 'option-empty';
            li.textContent = 'No character found';
            optionsEl.appendChild(li);
        }

        matches.forEach((m, i) => {
            const li = document.createElement('li');
            li.className = 'option';
            li.id = 'opt-' + i;
            li.setAttribute('role', 'option');

            const img = document.createElement('img');
            img.src = portrait(m.name);
            img.alt = '';
            img.loading = 'lazy';

            const label = document.createElement('span');
            const end = m.idx + q.length;
            label.append(m.name.slice(0, m.idx));
            const mark = document.createElement('mark');
            mark.textContent = m.name.slice(m.idx, end);
            label.append(mark, m.name.slice(end));

            li.append(img, label);
            li.addEventListener('mousedown', (e) => { e.preventDefault(); submitGuess(m.name); });
            li.addEventListener('mousemove', () => setActive(i));
            optionsEl.appendChild(li);
        });

        optionsEl.hidden = false;
        input.setAttribute('aria-expanded', 'true');
        setActive(activeIndex);
    }

    function setActive(i) {
        activeIndex = i;
        [...optionsEl.querySelectorAll('.option')].forEach((el, idx) => {
            const on = idx === i;
            el.classList.toggle('active', on);
            el.setAttribute('aria-selected', on);
            if (on) {
                el.scrollIntoView({ block: 'nearest' });
                input.setAttribute('aria-activedescendant', el.id);
            }
        });
    }

    function closeOptions() {
        optionsEl.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
    }

    input.addEventListener('input', renderOptions);
    input.addEventListener('focus', () => { if (input.value.trim()) renderOptions(); });
    input.addEventListener('blur', closeOptions);
    input.addEventListener('keydown', (e) => {
        const open = !optionsEl.hidden && matches.length;
        if (e.key === 'ArrowDown' && open) {
            e.preventDefault();
            setActive((activeIndex + 1) % matches.length);
        } else if (e.key === 'ArrowUp' && open) {
            e.preventDefault();
            setActive((activeIndex - 1 + matches.length) % matches.length);
        } else if (e.key === 'Enter' || (e.key === 'Tab' && open)) {
            if (open) {
                e.preventDefault();
                submitGuess(matches[Math.max(activeIndex, 0)].name);
            } else if (e.key === 'Enter' && input.value.trim()) {
                const s = $('search');
                s.classList.remove('shake'); void s.offsetWidth; s.classList.add('shake');
            }
        } else if (e.key === 'Escape') {
            closeOptions();
        }
    });

    // ---------- Guessing ----------
    let busy = false;

    function submitGuess(name) {
        if (busy || isSolved() || store.today.guesses.includes(name)) return;

        const firstGuess = store.today.guesses.length === 0;
        store.today.guesses.push(name);
        const n = store.today.guesses.length;
        const correct = name === ANSWER;
        const s = store.stats;

        if (firstGuess) s.played++;
        store.history[PUZZLE] = { guesses: n, won: correct, answer: correct ? ANSWER : undefined };

        if (correct) {
            s.wins++;
            s.currentStreak = s.lastWinDay === PUZZLE - 1 ? s.currentStreak + 1 : 1;
            s.maxStreak = Math.max(s.maxStreak, s.currentStreak);
            s.lastWinDay = PUZZLE;
            s.totalGuesses += n;
            s.bestSolve = s.bestSolve === null ? n : Math.min(s.bestSolve, n);
            s.dist[n] = (s.dist[n] || 0) + 1;
        }
        saveStore();

        input.value = '';
        closeOptions();
        renderChips(true);
        updatePrompt();

        const delay = addRow(name, true);
        if (correct) {
            busy = true;
            input.disabled = true;
            setTimeout(() => {
                busy = false;
                showWin(true);
            }, delay + 200);
        }
    }

    // Returns how long the reveal animation takes (ms)
    function addRow(name, animate) {
        $('board').hidden = false;
        $('legend').hidden = false;

        const result = CD.characterGuess(ANSWER, name);
        const stats = CD.loadCharacterStats(name);

        const row = document.createElement('div');
        row.className = 'row';
        if (result.Guess === 'correct') row.classList.add('winner');

        const pc = document.createElement('div');
        pc.className = 'cell-portrait';
        pc.title = name;
        const img = document.createElement('img');
        img.src = portrait(name);
        img.alt = name;
        const tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = name;
        pc.append(img, tag);
        row.appendChild(pc);

        const cells = COLUMNS.map((key) => {
            const cell = document.createElement('div');
            cell.className = 'cell is-' + result[key];
            if (!animate) cell.classList.add('no-anim', 'flipped');

            const arrowKey = ARROW_FOR[key];
            if (arrowKey && result[key] !== 'correct') {
                const a = result[arrowKey];
                if (a === 'higher') cell.classList.add('arrow-up');
                else if (a === 'lower') cell.classList.add('arrow-down');
                else if (a === 'undefined') cell.classList.add('arrow-unknown');
            }

            const inner = document.createElement('div');
            inner.className = 'cell-inner';
            const front = document.createElement('div');
            front.className = 'face face-front';
            const back = document.createElement('div');
            back.className = 'face face-back';
            const val = document.createElement('span');
            val.textContent = stats[key];
            back.appendChild(val);
            inner.append(front, back);
            cell.appendChild(inner);
            row.appendChild(cell);
            return cell;
        });

        rowsEl.prepend(row);

        if (!animate) return 0;
        cells.forEach((c, i) => setTimeout(() => c.classList.add('flipped'), 60 + i * FLIP_STAGGER));
        return 60 + (cells.length - 1) * FLIP_STAGGER + FLIP_TIME;
    }

    function updatePrompt() {
        const n = store.today.guesses.length;
        $('prompt-sub').textContent = n === 0
            ? 'Type a name to start. Each guess shows you how close you are.'
            : `${plural(n, 'guess')} so far. Keep going!`;
    }

    // ---------- Win ----------
    function showWin(fresh) {
        $('play-card').hidden = true;
        const n = store.today.guesses.length;
        $('win-portrait').src = portrait(ANSWER);
        $('win-portrait').alt = ANSWER;
        $('win-name').textContent = ANSWER;
        $('win-meta').textContent = `Solved in ${plural(n, 'guess')} · 🔥 ${store.stats.currentStreak} day streak`;
        $('win-card').hidden = false;
        $('share-btn-modal').hidden = false;
        renderChips();
        if (fresh) {
            pop($('chip-streak').parentElement);
            $('win-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
            setTimeout(openStats, 900);
        }
    }

    // ---------- Stats modal ----------
    const BUCKETS = [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 7], [8, 10], [11, 15], [16, Infinity]];
    const bucketLabel = ([a, b]) => (a === b ? String(a) : b === Infinity ? a + '+' : `${a}–${b}`);

    function renderStats() {
        const s = store.stats;
        $('st-played').textContent = s.played;
        $('st-winpct').textContent = s.played ? Math.round((s.wins / s.played) * 100) : 0;
        $('st-streak').textContent = s.currentStreak;
        $('st-max').textContent = s.maxStreak;
        $('st-avg').textContent = s.wins ? (s.totalGuesses / s.wins).toFixed(1) : '–';
        $('st-bestsolve').textContent = s.bestSolve ? plural(s.bestSolve, 'guess') : '–';

        // Last 14 days calendar
        const cal = $('st-calendar');
        cal.innerHTML = '';
        for (let d = PUZZLE - 13; d <= PUZZLE; d++) {
            const h = store.history[d];
            const el = document.createElement('div');
            el.className = 'cal-day';
            if (h && h.won) { el.classList.add('won'); el.textContent = h.guesses; }
            else if (h) el.classList.add('started');
            if (d === PUZZLE) el.classList.add('today');
            el.title = `#${d}: ` + (h ? (h.won ? `solved in ${plural(h.guesses, 'guess')}` : 'not solved') : 'not played');
            cal.appendChild(el);
        }

        // Distribution
        const counts = BUCKETS.map(([a, b]) =>
            Object.entries(s.dist).reduce((sum, [k, v]) => (k >= a && k <= b ? sum + v : sum), 0));
        const max = Math.max(1, ...counts);
        const todayN = isSolved() ? store.today.guesses.length : null;
        const dist = $('st-dist');
        dist.innerHTML = '';
        BUCKETS.forEach((bk, i) => {
            const row = document.createElement('div');
            row.className = 'dist-row';
            const key = document.createElement('span');
            key.className = 'dist-key';
            key.textContent = bucketLabel(bk);
            const bar = document.createElement('div');
            bar.className = 'dist-bar';
            if (todayN !== null && todayN >= bk[0] && todayN <= bk[1]) bar.classList.add('hl');
            bar.style.width = Math.max(8, (counts[i] / max) * 100) + '%';
            bar.textContent = counts[i];
            row.append(key, bar);
            dist.appendChild(row);
        });
    }

    function openStats() {
        renderStats();
        if (!$('stats-modal').open) $('stats-modal').showModal();
    }

    // Close dialogs on backdrop click
    document.querySelectorAll('dialog').forEach((dlg) => {
        dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    });

    $('stats-btn').addEventListener('click', openStats);
    $('win-stats-btn').addEventListener('click', openStats);
    $('help-btn').addEventListener('click', () => $('help-modal').showModal());

    // ---------- Share ----------
    function shareText() {
        const emoji = { correct: '🟩', partial: '🟨', incorrect: '🟥' };
        const lines = store.today.guesses.map((g) => {
            const r = CD.characterGuess(ANSWER, g);
            return COLUMNS.map((k) => {
                if (ARROW_FOR[k] && r[k] !== 'correct') {
                    const a = r[ARROW_FOR[k]];
                    if (a === 'higher') return '🔼';
                    if (a === 'lower') return '🔽';
                }
                return emoji[r[k]] || '⬛';
            }).join('');
        });
        const MAX = 10;
        const shown = lines.length > MAX ? [...lines.slice(0, MAX - 1), `…+${lines.length - (MAX - 1)} more`] : lines;
        const n = store.today.guesses.length;
        return [
            `ReZerodle #${PUZZLE}: solved in ${plural(n, 'guess')} 🔥${store.stats.currentStreak}`,
            '',
            ...shown,
            '',
            location.origin + location.pathname
        ].join('\n');
    }

    async function share() {
        const text = shareText();
        try {
            if (navigator.share && matchMedia('(pointer: coarse)').matches) {
                await navigator.share({ text });
                return;
            }
            await navigator.clipboard.writeText(text);
            toast('Result copied to clipboard!');
        } catch {
            toast('Could not copy. Try again.');
        }
    }
    $('share-btn').addEventListener('click', share);
    $('share-btn-modal').addEventListener('click', share);

    // ---------- Countdown ----------
    function tick() {
        const now = new Date();
        const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        const diff = next - now;
        if (diff <= 1000) { setTimeout(() => location.reload(), 1500); }
        const h = Math.floor(diff / 3.6e6);
        const m = Math.floor((diff % 3.6e6) / 6e4);
        const sec = Math.floor((diff % 6e4) / 1000);
        const str = [h, m, sec].map((x) => String(x).padStart(2, '0')).join(':');
        $('countdown').textContent = str;
        $('countdown-modal').textContent = str;
    }
    tick();
    setInterval(tick, 1000);

    // ---------- Boot: restore today's progress ----------
    store.today.guesses.forEach((g) => addRow(g, false));
    renderChips();
    updatePrompt();
    if (isSolved()) showWin(false);
    else if (!store.seenHelp && store.stats.played === 0) {
        // First visit ever: show how to play
        store.seenHelp = true;
        saveStore();
        setTimeout(() => { if (!document.querySelector('dialog[open]')) $('help-modal').showModal(); }, 400);
    }
})();
