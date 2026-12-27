// Онлайн UA 0.1.1 | Lampa, Tizen 5+, webOS. No secrets in this file.
(function (w, d) {
    'use strict';
    var API = 'https://lampa-online-ua.andreygerrard777.workers.dev';
    var PAGES = ''; // Optional fallback: https://<account>.github.io/lampa-online-ua/
    var L = w.Lampa, $ = w.jQuery || w.$, current = d.currentScript;
    if (!L || !$ || !L.Listener || !L.Select || !L.Player || w.onlineUaV01) return;
    var archiveName = 'Велике пограбування поїзда (1903)';
    var base = PAGES || (current && current.src) || '';
    if (!PAGES && !/\/online\.js([?#]|$)/.test(base)) {
        var scripts = d.querySelectorAll('script[src*="/online.js"]');
        base = scripts.length ? scripts[scripts.length - 1].src : '';
    }
    base = base.split(/[?#]/)[0].replace(/\/online\.js$/, '/').replace(/\/+$/, '');
    API = API.replace(/\/+$/, '');
    function clean(str) {
        return String(str || '').replace(/[<>&"'\x00-\x1f]/g, '').trim().slice(0,90);
    }
    function notify(msg) { if (L.Noty) L.Noty.show(msg); }
    function restore() { L.Controller.toggle('content'); }
    function menu(title, items, back) {
        L.Select.show({title:title, items:items, onBack:back || restore,
            onSelect:function (row) { if (row && row.run) row.run(); }});
    }
    function option(title, subtitle, run) { return {title:title, subtitle:subtitle, run:run}; }
    function pick(title, rows, next, back) {
        if (rows.length === 1) return next(rows[0], back);
        function show() {
            menu(title, rows.map(function (v) {
                return option(v, '', function () { next(v, show); });
            }), back);
        }
        show();
    }
    function play(name, url, quality) {
        restore();
        var item = {title:name, url:url};
        if (quality && Object.keys(quality).length > 1) item.quality = quality;
        L.Player.play(item);
        if (L.Player.playlist) L.Player.playlist([item]);
    }
    function direct(id) {
        if (id !== '5698') return [];
        return ['the-great-train-robbery-1903-tmdb5698','TheGreatTrainRobbery1903_201307'].map(function (key,i) {
            return {provider:'Internet Archive', audio:'Архівна копія', quality:i ? '240p' : '1080p',
                url:'https://archive.org/download/' + key + '/The%20Great%20Train%20Robbery%20(1903).mp4'};
        });
    }
    function rowsFor(sources, apiCount) {
        var seen = Object.create(null), rows = [];
        sources.forEach(function (s, index) {
            if (!s || typeof s.url !== 'string' || !/^https:\/\/[^\/\s@]+\/[^\s<>"\\]*$/i.test(s.url) || seen[s.url]) return;
            seen[s.url] = true;
            rows.push({url:s.url, fromAPI:index < apiCount, provider:clean(s.provider) || 'Джерело',
                voice:clean(s.audio) || 'Основна', quality:clean(s.quality) || 'Авто'});
        });
        return rows;
    }
    function distinct(rows, key) {
        return rows.map(function (r) {return r[key];}).filter(function (v,i,a) {return a.indexOf(v) === i;});
    }

    function selectStream(name, rows, back) {
        pick('Джерело', distinct(rows,'provider'), function (provider, prev) {
            var from = rows.filter(function (r) {return r.provider === provider;});
            pick('Озвучення', distinct(from,'voice'), function (voice, prevVoice) {
                var choices = from.filter(function (r) {return r.voice === voice;});
                var quality = {};
                choices.forEach(function (r) {
                    if (/^[1-9]\d{1,3}p?$/.test(r.quality)) quality[parseInt(r.quality,10) + 'p'] = r.url;
                });
                var options = choices.map(function (r) {
                    var source = r.fromAPI ? 'API' : (API ? 'Резерв' : 'Прямий доступ');
                    return option(r.quality, voice + ' · ' + source, function () {play(name,r.url);});
                });
                if (Object.keys(quality).length > 1) {
                    options.push(option('Вибір у плеєрі', 'За налаштуваннями Lampa', function () {
                        play(name,choices[0].url,quality);
                    }));
                }
                menu('Якість · ' + provider,options,prevVoice);
            },prev);
        },back);
    }
    function open(movie, root) {
        var name = clean(movie.title || movie.name) || 'Онлайн UA';
        var id = String(movie.id || '');
        var tv = movie.media_type === 'tv' || !!movie.first_air_date || !!movie.number_of_seasons ||
            (movie.media_type !== 'movie' && !!movie.name && !movie.title);
        function message(title, detail, back) {
            menu(title,[option('Повернутися',detail,back)],back);
        }
        function lookup(path, title, fallback, back) {
            function finish(res, error) {
                var rows = rowsFor(res.concat(fallback),res.length);
                if (rows.length) {
                    if (error) notify('API недоступний. Використовую пряме джерело.');
                    selectStream(title,rows,back);
                } else if (error) message('Помилка API',error,back);
                else message('Джерел не знайдено', API ? 'Для цієї картки немає відео в підключених джерелах.' :
                    'Поки доступний лише архівний приклад. Для інших карток підключіть API.',back);
            }
            if (!API) return finish([]);
            var xhr = new XMLHttpRequest(), ended = false;
            function end(data, error) {
                if (ended) return;
                ended = true;
                if (L.Select.close) L.Select.close();
                if (!root.closest('body').length) return restore();
                finish(data,error);
            }
            function cancel() { ended = true; xhr.abort(); back(); }
            menu('Шукаю джерела…',[option('Скасувати',title,cancel)],cancel);
            try {
                xhr.open('GET',API + path,true);
                xhr.timeout = 8500;
                xhr.onload = function () {
                    if (xhr.status !== 200) return end([], 'HTTP ' + xhr.status);
                    var data;
                    try {data = JSON.parse(xhr.responseText);} catch (_) {}
                    if (!data || !Array.isArray(data.sources)) return end([],'Невідомий формат відповіді');
                    end(data.sources);
                };
                xhr.onerror = function () {end([],'Перевірте адресу API та з’єднання');};
                xhr.ontimeout = function () {end([],'Сервер не відповів за 8,5 с');};
                xhr.send(null);
            } catch (_) {end([],'Перевірте адресу API');}
        }
        function film(key,title) {lookup('/v1/movies/' + key,title,direct(key),home);}
        function seasons() {
            var list = (Array.isArray(movie.seasons) ? movie.seasons : []).filter(function (s) {
                return s && /^\d{1,3}$/.test(String(s.season_number)) && Number(s.episode_count) > 0;
            });
            if (!list.length) return message('Немає списку сезонів','Картка не передала кількості епізодів.',home);
            menu('Сезон',list.map(function (s) {
                var n = s.season_number;
                function episodes() {
                    var eps = [];
                    function entry(e) {
                        return option('Серія ' + e, 'Сезон ' + n,function () {
                            lookup('/v1/tv/' + id + '/seasons/' + n + '/episodes/' + e,
                                name + ' · S' + n + 'E' + e,[],episodes);
                        });
                    }
                    for (var e=1;e<=Math.min(5000,Number(s.episode_count));e++) eps.push(entry(e));
                    menu('Сезон ' + n,eps,seasons);
                }
                return option('Сезон ' + n, 'Епізодів · ' + Number(s.episode_count),episodes);
            }),home);
        }
        function home() {
            var items = [option(tv ? 'Вибрати серію' : 'Знайти фільм',name,function () {
                if (!/^[1-9]\d{0,8}$/.test(id) || (movie.source && movie.source !== 'tmdb'))
                    return message('Потрібна картка TMDB','Відкрийте фільм або серіал у каталозі TMDB.',home);
                if (tv) seasons(); else film(id,name);
            }), option('Архівний фільм',archiveName,function () {film('5698',archiveName);}),
            option('Тест плеєра','10 секунд · H.264 · без звуку',function () {
                if (!/^https?:\/\//i.test(base)) return message('Не визначено адресу','Вкажіть PAGES у файлі online.js.',home);
                play('Онлайн UA · Тест',base + '/check.mp4');
            })];
            menu('Онлайн UA 0.1.1 · ' + (API ? 'Пошук через API' : 'Прямий доступ'),items,restore);
        }
        home();
    }
    L.Listener.follow('full',function (e) {
        if (!e || e.type !== 'complite' || !e.object || !e.object.activity || !e.data || !e.data.movie) return;
        var root = $(e.object.activity.render());
        if (root.find('.view--online-ua-v01').length) return;
        var box = root.find('.full-start-new__buttons, .full-start__buttons').eq(0);
        if (!box.length) box = root.find('.view--torrent, .view--trailer').eq(0).parent();
        if (!box.length) return;
        var button = $('<div class="full-start__button selector view--online-ua-v01">' +
            '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 3L21 12 6 21Z"/></svg>' +
            '<span>Онлайн UA</span></div>');
        button.on('hover:enter',function () {open(e.data.movie,root);});
        box.append(button);
    });
    w.onlineUaV01 = true;
})(window,document);
