// Онлайн UA 0.5.0 | Lampa, Tizen 5+, webOS. No secrets in this file.
(function (w, d) {
    'use strict';
    var API = "https://lampa-online-ua-test.onrender.com";
    var L = w.Lampa, $ = w.jQuery || w.$;
    if (!L || !$ || !L.Listener || !L.Select || !L.Player || w.onlineUa05) return;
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
    function prefs(key) {
        try { return L.Storage.get('ua05_pref_' + key, {}) || {}; }
        catch (_) { return {}; }
    }
    function remember(key, row, quality) {
        try { L.Storage.set('ua05_pref_' + key, {provider:row.provider, voice:row.voice, quality:quality}); }
        catch (_) {}
    }
    function pick(title, rows, preferred, next, back) {
        if (rows.length === 1 && title !== 'Джерело') return next(rows[0], back);
        function show() {
            menu(title, rows.map(function (v) {
                var it = option(v, v === preferred ? 'Останній вибір' : '', function () { next(v, show); });
                it.selected = v === preferred;
                return it;
            }), back);
        }
        show();
    }
    function safeLink(url) {
        return typeof url === 'string' && /^https:\/\/[^\/\s@\\<>"']+\/[^\s<>"\\]*$/i.test(url);
    }
    function rowsFor(sources, apiCount) {
        var seen = Object.create(null), rows = [];
        sources.forEach(function (s, index) {
            if (!s || !safeLink(s.url) || seen[s.provider+'|'+s.audio+'|'+s.url]) return;
            seen[s.provider+'|'+s.audio+'|'+s.url] = true;
            var subs = [];
            if (Array.isArray(s.subtitles)) s.subtitles.slice(0,12).forEach(function (t) {
                if (t && safeLink(t.url)) subs.push({label:clean(t.label) || 'Субтитри',url:t.url,lang:clean(t.lang)});
            });
            rows.push({url:s.url, fromAPI:index < apiCount, provider:clean(s.provider) || 'Джерело',
                alsoFrom:Array.isArray(s.alsoFrom)?s.alsoFrom.map(clean).filter(Boolean):[],voice:clean(s.audio) || 'Основна', quality:clean(s.quality) || 'Авто', subtitles:subs});
        });
        return rows;
    }
    function distinct(rows, key) {
        return rows.map(function (r) {return r[key];}).filter(function (v,i,a) {return a.indexOf(v) === i;});
    }
    function request(path, done, card) {
        var xhr = new XMLHttpRequest(), ended = false;
        function end(data,error) {
            if (ended) return;
            ended = true;
            done(data,error);
        }
        try {
            xhr.open(card ? 'POST' : 'GET',API + path,true);
            xhr.timeout = 90000;
            xhr.onload = function () {
                var data;
                try {data = JSON.parse(xhr.responseText);} catch (_) {}
                if (xhr.status === 404) return end([], 'Пошук 0.5 поки недоступний на сервері.');
                if (xhr.status === 503) return end([], 'Сервер зайнятий. Повторіть пошук трохи пізніше.');
                if (xhr.status === 502) {
                    if (data && data.error === 'klon_player_denied') return end([], 'Ashdi · плеєр відмовив у доступі (403)');
                    if (data && data.error === 'klon_card_denied') return end([], 'KlonTV · картка недоступна (403)');
                    return end([], 'Джерело тимчасово недоступне');
                }
                if (xhr.status !== 200) return end([], 'HTTP ' + xhr.status);
                if (!data || !Array.isArray(data.sources)) return end([],'Невідомий формат відповіді');
                end(data.sources, data.partial && !data.sources.length ? 'Частина джерел недоступна. Інші не знайшли відео.' : undefined);
            };
            xhr.onerror = function () {end([],'Перевірте адресу API та з’єднання');};
            xhr.ontimeout = function () {end([],'Сервер не відповів за 90 с. Повторіть пошук.');};
            xhr.send(card ? JSON.stringify(card) : null);
        } catch (_) {end([],'Перевірте адресу API');}
        return function () {if (!ended) {ended=true; xhr.abort();}};
    }
    function entry(title,row,quality) {
        var item={title:title,url:row.url};
        if (row.subtitles && row.subtitles.length) item.subtitles=row.subtitles;
        if (quality && Object.keys(quality).length>1) item.quality=quality;
        return item;
    }
    var queue=null;
    function loadNext() {
        var q=queue;
        if (!q || !q.next || q.pending || !API || !L.Player.playlist) return;
        var ep=q.next;
        q.pending=true;
        q.cancel=request(ep.path,function (raw) {
            if (queue!==q) return;
            var compatible=rowsFor(raw,raw.length).filter(function (r) {
                return r.provider===q.row.provider && r.voice===q.row.voice;
            });
            var row=compatible.filter(function (r) {return r.quality===q.row.quality;})[0] || compatible[0];
            if (!row || q.items.some(function (p) {return p.url===row.url;})) {
                q.next=null;
                q.pending=false;
                return;
            }
            q.items.push(entry(ep.title,row));
            q.next=ep.after();
            q.pending=false;
            L.Player.playlist(q.items);
        },ep.card);
    }
    function stopQueue() {
        var old=queue;
        queue=null;
        if (old && old.cancel) old.cancel();
    }
    if (L.Player.listener && L.Player.listener.follow) {
        L.Player.listener.follow('start',function (ev) {
            if (!queue || !ev || !ev.url) return;
            var i=queue.items.findIndex(function (item) {return item===ev || item.url===ev.url;});
            if (i<0) return stopQueue();
            if (i===queue.items.length-1) loadNext();
        });
        L.Player.listener.follow('destroy',function () {
            // Lampa also destroys the video while changing episodes.
            var current=queue;
            if (current && current.pending && current.cancel) current.cancel();
            if (current) current.pending=false;
        });
    }
    function play(item,next) {
        stopQueue();
        restore();
        var items=[item];
        var q=queue=next ? {items:items,row:next.row,next:next.episode} : null;
        L.Player.play(item);
        if (L.Player.playlist) L.Player.playlist(items);
        if (q && q===queue && items.length===1) loadNext();
    }
    function selectStream(name, rows, back, context) {
        var previous=prefs(context.key);
        pick('Джерело',distinct(rows,'provider'),previous.provider,function (provider,prev) {
            var from=rows.filter(function (r) {return r.provider===provider;});
            pick('Озвучення',distinct(from,'voice'),previous.voice,function (voice,prevVoice) {
                var choices=from.filter(function (r) {return r.voice===voice;});
                var quality={};
                choices.forEach(function (r) {
                    if (/^[1-9]\d{1,3}p?$/.test(r.quality)) quality[parseInt(r.quality,10)+'p']=r.url;
                });
                function launch(row, multi) {
                    remember(context.key,row,multi ? 'player' : row.quality);
                    play(entry(name,row,multi ? quality : null),context.next ? {row:row,episode:context.next} : null);
                }
                var options=choices.map(function (r) {
                    var source=provider;
                    var extra=r.alsoFrom && r.alsoFrom.length ? ' · також '+r.alsoFrom.join(', ') : '';
                    var it=option(r.quality,voice+extra+' · '+source,function () {launch(r,false);});
                    it.selected=previous.voice===voice && previous.quality===r.quality;
                    return it;
                });
                if (Object.keys(quality).length>1) {
                    var manual=option('Вибір у плеєрі','За налаштуваннями Lampa',function () {
                        launch(choices.filter(function (r) {return /^\d+p$/.test(r.quality);})[0] || choices[0],true);
                    });
                    manual.selected=previous.voice===voice && previous.quality==='player';
                    options.push(manual);
                }
                menu('Якість · '+provider,options,prevVoice);
            },prev);
        },back);
    }
    function open(movie, root) {
        var name = clean(movie.title || movie.name) || 'Онлайн UA';
        var id = String(movie.id || '');
        var tv = movie.media_type === 'tv' || !!movie.first_air_date || !!movie.number_of_seasons ||
            (movie.media_type !== 'movie' && !!movie.name && !movie.title);
        function cardInfo() {
            var year=Number(String((tv ? movie.first_air_date : movie.release_date) || movie.year || '').slice(0,4));
            if (!year || year<1870 || year>2100 || (!movie.name && !movie.title)) return null;
            var card={title:String(movie.title || movie.name).slice(0,160),year:year,
                original:String(movie.original_title || movie.original_name || '').slice(0,160)};
            if (tv) {
                card.last=Number(String(movie.last_air_date || '').slice(0,4)) || 0;
                card.seasons=Number(movie.number_of_seasons) || 0;
            }
            return card;
        }
        function message(title, detail, back) {
            menu(title,[option('Повернутися',detail,back)],back);
        }
        function lookup(path, title, fallback, back, context) {
            function finish(res, error) {
                var rows = rowsFor(res.concat(fallback),res.length);
                if (rows.length) {
                    if (error) notify('API недоступний. Використовую пряме джерело.');
                    selectStream(title,rows,back,context || {key:'movie'});
                } else if (error) message('Помилка API',error,back);
                else message('Джерел не знайдено', API ? 'Для цієї картки немає відео в підключених джерелах.' :
                    'Поки доступний лише архівний приклад. Для інших карток підключіть API.',back);
            }
            if (!API) return finish([]);
            var abort;
            function cancel() { if(abort) abort(); back(); }
            menu('Шукаю джерела…',[option('Скасувати',title + ' · Запуск сервера може тривати до 90 с',cancel)],cancel);
            abort=request(path,function (data,error) {
                if (L.Select.close) L.Select.close();
                if (!root.closest('body').length) return restore();
                finish(data,error);
            },context && context.card);
        }
        function film(key,title) {lookup('/v2/movies/' + key,title,[],home,{key:'movie',card:cardInfo()});}
        function seasons() {
            var list = (Array.isArray(movie.seasons) ? movie.seasons : []).filter(function (s) {
                return s && /^\d{1,3}$/.test(String(s.season_number)) && Number(s.episode_count) > 0;
            });
            if (!list.length) return message('Немає списку сезонів','Картка не передала кількості епізодів.',home);
            menu('Сезон',list.map(function (s) {
                var n = s.season_number;
                function episodes() {
                    var eps = [];
                    function descriptor(e) {
                        if (e>Number(s.episode_count)) return null;
                        return {path:'/v2/tv/'+id+'/seasons/'+n+'/episodes/'+e,
                            card:cardInfo(),title:name+' · S'+n+'E'+e,after:function () {return descriptor(e+1);}};
                    }
                    function choice(e) {
                        var ep=descriptor(e);
                        return option('Серія '+e,'Сезон '+n,function () {
                            lookup(ep.path,ep.title,[],episodes,{key:'tv_'+id,next:ep.after(),card:ep.card});
                        });
                    }
                    for (var e=1;e<=Math.min(5000,Number(s.episode_count));e++) eps.push(choice(e));
                    menu('Сезон ' + n,eps,seasons);
                }
                return option('Сезон ' + n, 'Епізодів · ' + Number(s.episode_count),episodes);
            }),home);
        }
        function home() {
            var items = [option(tv ? 'Вибрати серію' : 'Знайти фільм',name,function () {
                if (!/^[1-9]\d{0,8}$/.test(id) || (movie.source && movie.source !== 'tmdb'))
                    return message('Потрібна картка TMDB','Відкрийте фільм або серіал у каталозі TMDB.',home);
                if (!cardInfo()) return message('Неповна картка','Перевірте назву і рік у каталозі TMDB.',home);
                if (tv) seasons(); else film(id,name);
            })];
            menu('Онлайн UA 0.5.0',items,restore);
        }
        home();
    }
    L.Listener.follow('full',function (e) {
        if (!e || e.type !== 'complite' || !e.object || !e.object.activity || !e.data || !e.data.movie) return;
        var root = $(e.object.activity.render());
        if (root.find('.view--ua05').length) return;
        var box = root.find('.full-start-new__buttons, .full-start__buttons').eq(0);
        if (!box.length) box = root.find('.view--torrent, .view--trailer').eq(0).parent();
        if (!box.length) return;
        var button = $('<div class="full-start__button selector view--ua05">' +
            '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 3L21 12 6 21Z"/></svg>' +
            '<span>Онлайн UA 0.5</span></div>');
        button.on('hover:enter',function () {open(e.data.movie,root);});
        box.append(button);
    });
    w.onlineUa05 = true;
})(window,document);
