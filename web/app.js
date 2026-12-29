'use strict';
const $ = id => document.getElementById(id);
// The panel's CSP allows no style attributes in markup (style-src 'self'). Rendered HTML carries
// data-css instead, and this applies it through the CSSOM, which the policy permits.
const applyCss = root => { if (!(root instanceof Element)) return; const nodes = root.matches('[data-css]') ? [root] : []; nodes.push(...root.querySelectorAll('[data-css]')); for (const el of nodes) { el.style.cssText = el.dataset.css; el.removeAttribute('data-css'); } };
new MutationObserver(records => { for (const record of records) for (const node of record.addedNodes) applyCss(node); }).observe(document.documentElement, {childList: true, subtree: true});
const loginScreen = $('login-screen');
const state = {csrf:'',users:[],status:null,control:null,metrics:null,audit:null,usage:null,nodes:null,deletingNode:null,diagnostics:null,info:null,clientRelease:null,usageMonth:'',statistics:null,statisticsNode:'main',statisticsPeriod:'24h',statisticsDay:'',updates:null,auditFilterAction:'',auditFilterUser:'',errors:{},view:'overview',editing:null,deleting:null,profileUser:null,profile:null,profileRequest:0,busy:false,loading:false,loadedAt:null,groups:null,editingGroup:null,selected:new Set(),rowMenu:null,nodeGroups:null};
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const number = value => new Intl.NumberFormat('ru-RU').format(value);
const bytes = value => { if (value == null) return '—'; const n=Number(value); if(n<1024)return `${number(n)} Б`; const i=Math.min(5,Math.floor(Math.log(n)/Math.log(1024))); return `${(n/1024**i).toLocaleString('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1})} ${['Б','КиБ','МиБ','ГиБ','ТиБ','ПиБ'][i]}`; };
const speed = value => value ? `${number(value)} Мбит/с` : 'Без лимита';
function localDateTime(value){if(!value)return '';const d=new Date(value);if(Number.isNaN(d.getTime()))return '';return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19);}
function expiryFromForm(form,user){const field=form.elements.expires;const previous=user?.policy.expires_at||'';if(field.disabled||field.value===localDateTime(previous))return previous;return field.value?new Date(field.value).toISOString():'';}
function quotaFromForm(form,user){const field=form.elements.quota;const previous=user?.policy.quota_bytes||0;if(field.disabled||field.value===String(previous/1073741824))return previous;return Math.round(Number(field.value)*1073741824);}
function trafficFor(user){const live=state.control?.users.find(u=>u.id===user.id);if(!state.control?.usage||!live)return null;return {used:live.quota_used_bytes,limit:live.quota_bytes};}
const monthNames=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
// «2026-12» → «Декабрь 2026» или коротко «дек 2026»; месяцы учёта — календарные по UTC.
function monthLabel(month,short=false){const [year,index]=String(month||'').split('-').map(Number);const name=monthNames[index-1];if(!year||!name)return String(month||'');return short?`${name.slice(0,3)} ${year}`:`${name[0].toUpperCase()}${name.slice(1)} ${year}`;}
// Шкала в одних единицах с круглым шагом (0 / 0,5 / 1 / 1,5 МиБ), а не максимум, делённый на три.
function byteAxis(raw,suffix=''){const units=['Б','КиБ','МиБ','ГиБ','ТиБ'];const u=Math.min(4,Math.max(0,Math.floor(Math.log(Math.max(1,raw))/Math.log(1024))));const k=1024**u,v=Math.max(raw/k,1e-9);const base=10**Math.floor(Math.log10(v/3));const step=[1,2,2.5,5,10].map(m=>m*base).find(m=>v/m<=4)||10*base;const top=Math.max(step,Math.ceil(v/step-1e-9)*step);const ticks=[];for(let t=0;t<=top+1e-9;t+=step)ticks.push(t);return {max:top*k,unit:k,ticks:ticks.map(t=>({value:t*k,label:t===0?'0':`${Number(t.toFixed(2)).toLocaleString('ru-RU')} ${units[u]}${suffix}`}))};}
const utcMonth=()=>new Date().toISOString().slice(0,7);
// Доля строки — полоска через data-css: CSP панели запрещает style в разметке.
const shareBar=(part,total)=>{const value=total>0?part/total*100:0;return `<span class="share-cell"><small>${value>0&&value<.1?'&lt;0,1':value.toLocaleString('ru-RU',{maximumFractionDigits:1})}%</small><span class="share-bar"><i data-css="width:${Math.min(100,value).toFixed(2)}%"></i></span></span>`;};
function trafficView() {
  const usage = state.usage;
  const picker = usage?.months?.length ? `<label class="inline-field"><span>Месяц</span><select id="usage-month" aria-label="Месяц расхода">${usage.months.map(month => `<option value="${escapeHTML(month)}"${month===usage.month?' selected':''}>${escapeHTML(monthLabel(month))}</option>`).join('')}</select></label>` : '';
  const head = `<div class="panel-head"><h2>Расход по пользователям</h2><div class="panel-tools">${picker}<a href="#users">Все пользователи →</a></div></div>`;
  if (!usage) return `<section class="panel usage-panel">${head}<p class="empty">Учёт расхода недоступен.</p></section>`;
  const total = usage.totals?.charged_bytes ?? ((usage.totals?.download_bytes || 0) + (usage.totals?.upload_bytes || 0));
  // Сначала те, кто расходует больше: так видно, на кого уходит трафик месяца.
  const records = usage.records.map(record => ({record, user: state.users.find(u => u.id === record.user_id)}))
    .filter(row => row.user).sort((a, b) => b.record.charged_bytes - a.record.charged_bytes || a.user.username.localeCompare(b.user.username, 'ru'));
  const shown = state.usageAll ? records : records.slice(0, 10);
  const rows = shown.map(({record, user}) => {
    const live = metricsFor(user), access = policyStatus(user), quota = user.policy.quota_bytes;
    // «Доступ разрешён» и «все локации» — обычное состояние; в таблице остаются только отличия от него.
    const limits = [];
    if (access[0] !== 'Доступ разрешён') limits.push(`<span class="tag ${access[1]}">${access[0]}</span>`);
    if (user.locations && user.locations.applied < user.locations.total) limits.push(`<span class="tag warn">Локации ${user.locations.applied} из ${user.locations.total}</span>`);
    return `<tr>
      <td><span class="user-identity">${live?.sessions > 0 ? '<span class="user-online-dot" aria-hidden="true"></span>' : ''}<strong>${escapeHTML(user.username)}</strong></span>
        ${state.metrics ? `<small>${live?.sessions > 0 ? 'В сети' : 'Не в сети'}</small>` : ''}${limits.length ? `<span class="usage-limits-inline">${limits.join('')}</span>` : ''}</td>
      <td class="usage-limits">${limits.join('')}</td>
      <td class="num">${shareBar(record.charged_bytes, total)}</td>
      <td class="num">${bytes(record.charged_bytes)}${quota ? `<small>Остаток ${bytes(Math.max(0, quota-record.charged_bytes))} из ${bytes(quota)}</small>` : ''}</td>
    </tr>`;
  }).join('');
  const partial = usage.month === utcMonth() ? ` (по ${new Date().getUTCDate()}-е)` : '';
  return `<section class="panel usage-panel">${head}
    <p class="usage-total">Итого за ${escapeHTML(monthLabel(usage.month).toLowerCase())}${partial}: <strong>${bytes(total)}</strong></p>
    <div class="table-wrap"><table class="overview-traffic-table"><thead><tr><th>Пользователь</th><th>Ограничения</th><th class="num">Доля</th><th class="num">Расход</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="4" class="empty">В загруженных отчётах за этот месяц нет расхода по существующим пользователям.</td></tr>'}</tbody></table></div>
    <div class="table-foot">${records.length > 10 ? `<button id="usage-all" aria-expanded="${state.usageAll ? 'true' : 'false'}">${state.usageAll ? 'Свернуть до 10' : `Показать всех (${records.length})`}</button>` : ''}${usage.next_after ? '<button id="usage-more">Загрузить ещё</button>' : ''}</div>
    <p class="hint">Месяц считается по UTC. Итог включает расход удалённых пользователей.${hasNodes() ? ' При подключённых нодах общая квота недоступна.' : ''}</p></section>`;
}

function trafficChart() {
  const history = [...(state.usageHistory || [])].sort((a,b) => a.month.localeCompare(b.month));
  const head = '<div class="panel-head"><h2>Трафик по месяцам</h2><span class="hint">UTC</span></div>';
  if (!history.length) return `<section class="panel traffic-chart">${head}<p class="empty">История трафика пока недоступна.</p></section>`;
  const down = report => report.totals.download_bytes || 0, up = report => report.totals.upload_bytes || 0;
  // Месяц — отдельный итог, поэтому столбцы, а не линия: между месяцами нет промежуточных значений.
  const axis = byteAxis(Math.max(1024, ...history.flatMap(r => [down(r), up(r)])) * 1.12), max = axis.max;
  const y = value => 182 - Math.min(value, max) / max * 142;
  const slot = 528 / history.length, width = Math.min(34, slot * .3), current = utcMonth();
  const title = report => monthLabel(report.month, true) + (report.month === current ? ` · по ${new Date().getUTCDate()}-е` : '');
  const bars = history.map((report, i) => {
    const centre = 74 + slot * (i + .5);
    return [[down(report), 'download_bytes', centre - width - 2], [up(report), 'upload_bytes', centre + 2]].map(([value, cls, x]) =>
      `<g class="${cls}"><rect class="month-bar" x="${x}" y="${y(value)}" width="${width}" height="${182 - y(value)}" rx="2"/><text class="month-value" x="${x + width/2}" y="${y(value) - 6}" text-anchor="middle">${(value/axis.unit).toLocaleString('ru-RU',{maximumFractionDigits:1})}</text></g>`).join('');
  }).join('');
  const hits = history.map((report, i) => `<rect class="chart-hit" x="${74 + slot * i}" y="40" width="${slot}" height="142" data-tip="${escapeHTML(`${title(report)}|${chartNames.download}~${bytes(down(report))}|${chartNames.upload}~${bytes(up(report))}`)}"/>`).join('');
  return `<section class="panel traffic-chart month-chart">${head}<svg viewBox="0 0 620 222" role="img" aria-label="Трафик по месяцам: к клиентам и от клиентов">
    ${axis.ticks.map(t => `<line x1="74" x2="602" y1="${y(t.value)}" y2="${y(t.value)}" class="chart-grid"/><text class="chart-value" x="0" y="${y(t.value)+4}">${t.label}</text>`).join('')}
    ${bars}${hits}<line class="chart-cursor" x1="0" x2="0" y1="40" y2="182" data-css="display:none"/>
    ${history.map((report, i) => `<text class="chart-tick" x="${74 + slot * (i + .5)}" y="208" text-anchor="middle">${escapeHTML(title(report))}</text>`).join('')}</svg>
    <div class="chart-legend"><span>${chartNames.download}</span><span>${chartNames.upload}</span></div><p class="hint">Итоги календарных месяцев по UTC, не скорость в реальном времени. Текущий месяц неполный.</p></section>`;
}
async function usagePage(button){await run(button,async()=>{const page=await api('/usage?'+new URLSearchParams({month:state.usage.month,after:state.usage.next_after}));state.usage={...page,records:[...state.usage.records,...page.records]};render();});}
const messages = {invalid_site_page:'Нужна полная страница HTML в кодировке UTF-8, до 512 КБ.',invalid_site_options:'Название — до 60 символов.',site_not_served:'Этот сервер не показывает сайт-заглушку: в его настройках он выключен.',apply_pending_first:'У пользователя есть неприменённые изменения. Сначала нажмите «Применить», потом меняйте доступ.',rotated_not_applied:'Новый пароль сохранён, но движок его не подтвердил: старый доступ пока работает. Нажмите «Применить» у пользователя, затем откройте его ссылку подписки заново.',group_required:'Выберите группу: она определяет, какие локации доступны пользователю.',group_not_empty:'В группе ещё есть участники. Переведите их в другую группу, потом удаляйте.',group_fixed:'Группу по умолчанию удалить нельзя: в неё попадают пользователи, когда ничего другого не задано.',group_not_found:'Группа не найдена. Обновите страницу.',invalid_group:'Название группы должно быть от 1 до 40 символов.',unknown_location:'Локация не найдена: возможно, нода удалена. Обновите страницу.',invalid_client_settings:"Проверьте названия, адреса, приложения, DNS, сети мимо Netlane и маршруты по серверам. Нельзя больше 10 наборов, 8 публичных DNS, 64 сетей или 10 маршрутов; сети — IPv4 от /8; у маршрута свой сервер и хотя бы один сайт или программа.",client_settings_conflict:"Настройки изменены в другой сессии. Обновите страницу перед сохранением.",invalid_second_factor:"Неверный или уже использованный код. Дождитесь нового кода или используйте резервный.",factor_retry:"Настройки 2FA изменились. Обновите страницу и повторите действие.",quota_not_supported_with_nodes:'При подключённых нодах месячная квота не поддерживается: каждая нода считает трафик отдельно.',quota_set_remove_first:'Сначала уберите месячную квоту у пользователей',sync_prefix_missing:'Перезапустите панель: ей нужно создать адрес для нод.',node_not_found:'Нода уже удалена. Обновите страницу.',invalid_node_identity:'Название — до 64 печатных символов, страна — две латинские буквы.',invalid_audit_query:'Не удалось загрузить более ранние события.',invalid_server_identity:'Название — до 64 символов без управляющих; страна — две латинские буквы (NL, DE) или пусто.',invalid_credentials:'Неверный логин или пароль.',invalid_current_password:'Текущий пароль указан неверно.',weak_password:'Новый пароль должен содержать от 12 до 1024 символов.',password_unchanged:'Новый пароль совпадает с текущим.',password_change_unavailable:'Смена пароля недоступна в этом режиме запуска панели.',config_unavailable:'Не удалось прочитать настройки панели на сервере.',config_write_failed:'Не удалось сохранить новый пароль на сервере. Пароль не изменён.',too_many_attempts:'Слишком много попыток. Повторите через минуту.',login_busy:'Вход занят. Повторите через несколько секунд.',authentication_required:'Сессия завершилась. Войдите снова.',username_exists:'Такое имя уже занято.',invalid_user:'Проверьте имя и параметры пользователя.',revision_conflict_or_missing_user:'Пользователь изменён в другой сессии. Обновите список и откройте форму заново.',quota_or_expiry_not_supported_yet:'Этот endpoint ещё не поддерживает ограничение. Доступ не применён.',quota_not_supported_yet:'Месячная квота ещё не поддерживается. Доступ не применён.',endpoint_control_unavailable:'Endpoint недоступен. Сохранённые настройки не подтверждены.',enabled_applied_user_required:'Сначала включите пользователя и примените настройки.',csrf_required:'Сессия устарела. Обновите страницу.',invalid_protocol:'Выберите HTTP/2 или HTTP/3.',endpoint_expiry_not_supported:'Текущая версия endpoint ещё не поддерживает срок доступа.',user_expired:'Срок доступа истёк. Продлите его и примените изменения.',endpoint_quota_not_supported:'Текущий endpoint ещё не поддерживает месячную квоту.',user_quota_exhausted:'Месячная квота исчерпана. Увеличьте лимит или дождитесь нового месяца.',usage_month_unavailable:'Статистика этого месяца недоступна.',endpoint_remove_not_supported:'Текущий endpoint ещё не поддерживает удаление пользователей.',removed_but_reconciliation_required:'Доступ отозван на VPN-сервере, но запись в панели ещё не удалена. Обновите страницу и повторите удаление.',endpoint_acknowledgement_mismatch:'Endpoint не подтвердил результат операции. Обновите страницу и повторите.',revision_conflict:'Политика на VPN-сервере изменилась. Обновите страницу перед повторной операцией.'};
async function api(path, options={}) {
  let response;
  try { response=await fetch('/api/v1'+path,{...options,headers:{'Content-Type':'application/json','X-CSRF-Token':state.csrf,...options.headers},credentials:'same-origin',cache:'no-store'}); }
  catch { throw new Error('Нет соединения с панелью. Проверьте сеть и повторите действие.'); }
  const result = response.status===204 ? {} : await response.json();
  if(!response.ok){if(response.status===401 && path!=='/auth/login')showLogin();throw new Error((messages[result.error]&&result.users?messages[result.error]+': '+result.users.join(', ')+'.':messages[result.error]) || `Запрос не выполнен (${response.status}): ${result.error || 'ошибка сервера'}`);}
  return result;
}
function showLogin(){resetLiveTraffic();sharedSettings=null;sharedDirty=false;document.body.prepend(loginScreen);$('login-form').elements.password.value='';showLoginFactor(false);state.csrf='';state.users=[];state.profile=null;state.profileUser=null;state.metrics=null;state.control=null;state.audit=null;state.usage=null;state.diagnostics=null;state.info=null;state.clientRelease=null;state.usageMonth='';state.statistics=null;state.statisticsPeriod='24h';state.statisticsNode='main';state.statisticsDay='';state.status=null;state.loadedAt=null;for(const dialog of document.querySelectorAll('dialog'))dialog.close();$('profile-link').value='';setQR('profile-qr','');$('profile-result').hidden=true;$('content').replaceChildren();$('workspace').hidden=true;loginScreen.hidden=false;}
function showWorkspace(session){state.csrf=session.csrf_token;$('admin-name').textContent=session.username;loginScreen.remove();$('workspace').hidden=false;}
function notify(text){$('notice').textContent=text;$('notice').hidden=!text;}
function policyStatus(user){const live=state.control?.users.find(x=>x.id===user.id);if(!state.control)return ['Нет подтверждения','warn'];if(!live||live.revision!==user.desired_revision||user.desired_revision!==user.applied_revision||live.enabled!==user.policy.enabled||live.download_mbps!==user.policy.download_mbps||live.upload_mbps!==user.policy.upload_mbps||((live.enabled||state.status?.capabilities.durable_quotas)&&(live.quota_bytes||0)!==user.policy.quota_bytes)||((live.enabled||state.status?.capabilities.expiry)&&(live.expires_at||'')!==(user.policy.expires_at||'')))return ['Не применено','warn'];if(live.enabled&&live.quota_exhausted)return ['Квота исчерпана','warn'];if(live.enabled&&live.expired)return ['Срок истёк','warn'];return live.enabled?['Доступ разрешён','ok']:['Отключён','muted'];}
function metricsFor(user){if(!state.metrics)return null;const rows=state.metrics.clients.filter(x=>x.username===user.username);if(!rows.length)return null;return rows.reduce((sum,x)=>({sessions:sum.sessions+x.sessions,inbound:sum.inbound+x.inbound,outbound:sum.outbound+x.outbound,country:sum.country||x.country||"",transport:sum.transport||x.transport||""}),{sessions:0,inbound:0,outbound:0,country:"",transport:""});}
// «HTTP/2», «HTTP/3» or both; the number of connections when the server does not tell (a node before 0.9.0).
function transportText(sessions,transport){const count=`${number(sessions)} ${connectionsWord(sessions)}`;return transport?`<span title="${count}">${escapeHTML(transport)}</span>`:count;}
function connectionsWord(n){const t=n%100,o=n%10;return t>10&&t<20?'транспортных соединений':o===1?'транспортное соединение':o>=2&&o<=4?'транспортных соединения':'транспортных соединений';}
function tokensWord(n){const t=n%100,o=n%10;return t>10&&t<20?'токенов':o===1?'токен':o>=2&&o<=4?'токена':'токенов';}
function ago(iso){const s=Math.max(0,(Date.now()-new Date(iso).getTime())/1000);if(s<90)return 'только что';const m=Math.round(s/60);if(m<60)return `${m} мин назад`;const h=Math.round(m/60);if(h<24)return `${h} ч назад`;const d=Math.round(h/24);return d<31?`${d} дн назад`:new Date(iso).toLocaleDateString('ru-RU');}
function liveClient(user){return state.metrics?.clients.find(x=>x.username===user.username&&x.sessions>0&&x.ip);}
function liveIP(user){return liveClient(user)?.ip||'';}
function nodeConnection(user,id){return user.node_connections?.find(connection=>connection.node_id===id);}
function onlineUserRoute(){return /^#users\/online(?:\/([\w-]+))?$/.exec(location.hash);}
function isOnline(user){return !!(user.active_nodes?.length || metricsFor(user)?.sessions>0);}
function presenceCell(u,m){const seen=u.last_seen_at?`<small title="${escapeHTML(new Date(u.last_seen_at).toLocaleString('ru-RU'))}">`:'<small>';if(m&&m.sessions>0){const ip=liveIP(u)||u.last_ip;return `<span class="ok">В сети</span><small>${ip?escapeHTML(ip)+' · ':''}${transportText(m.sessions,m.transport)}</small>`;}if(!state.metrics)return u.last_seen_at?`<span class="muted">Нет данных</span>${seen}Был(а) ${ago(u.last_seen_at)}${u.last_ip?' · '+escapeHTML(u.last_ip):''}</small>`:'<span class="muted">Нет данных</span>';if(!u.last_seen_at)return '<span class="muted">Не в сети</span><small>Ещё не подключался</small>';return `<span class="muted">Не в сети</span>${seen}Был(а) ${ago(u.last_seen_at)}${u.last_ip?' · '+escapeHTML(u.last_ip):''}</small>`;}
function userStatus(u){const t=trafficFor(u);if(t&&t.limit&&t.used>=t.limit)return{k:'exhausted',label:'Квота исчерпана',cls:'st-exhausted'};if(u.policy.expires_at&&new Date(u.policy.expires_at).getTime()<=Date.now())return{k:'expired',label:'Срок истёк',cls:'st-expired'};if(!u.policy.enabled)return{k:'disabled',label:'Отключён',cls:'st-off'};if(isOnline(u))return{k:'online',label:'В сети',cls:'st-online'};if(u.last_seen_at)return{k:'offline',label:'Не в сети',cls:'st-off'};return{k:'never',label:'Ни разу не подключался',cls:'st-never'};}function lastSeenCell(u,m){if(u.active_nodes?.length || m?.sessions>0)return '<span class="ok">сейчас</span>';if(!u.last_seen_at)return '<span class="muted">—</span>';return `<span title="${escapeHTML(new Date(u.last_seen_at).toLocaleString('ru-RU'))}">${escapeHTML(ago(u.last_seen_at))}</span>`;}
function flagImage(country){if(!/^[A-Za-z]{2}$/.test(country||''))return '';const points=[...country.toUpperCase()].map(c=>(0x1F1E6+c.charCodeAt(0)-65).toString(16)).join('-');return `<img class="flag flag-emoji" src="/twemoji/${points}.svg" alt="" width="20" height="20" loading="lazy">`;}
function usageCell(u){
  const t=trafficFor(u), m=metricsFor(u), used=t?t.used:(m?m.inbound+m.outbound:null);
  if(used==null)return '<span class="muted">—</span>';
  if(!t?.limit){
    const caption=!t && u.policy.quota_bytes ? 'квота '+bytes(u.policy.quota_bytes) : 'без лимита';
    return `<div class="usage"><span class="used">${bytes(used)}</span><div class="usage-limit">${caption}</div></div>`;
  }
  const pct=Math.min(100,Math.round(used/t.limit*100)),cls=pct>=100?'full':pct>=80?'warn':'';
  return `<div class="usage"><div class="usage-top"><span class="used">${bytes(used)}</span><span class="pct">${pct}%</span></div><div class="usage-bar"><i class="${cls}" data-css="width:${pct}%"></i></div><div class="usage-limit">из ${bytes(t.limit)}</div></div>`;
}
function connectionAddress(ip,country){
  return ip?`<span class="connection">${flagImage(country)}<span class="ip">${escapeHTML(ip)}</span></span>`:'';
}
function connectionDetails(connection){
  const {ip,country,name,sessions,transport}=connection;
  return `${connectionAddress(ip,country)}<small>${escapeHTML(name)}${sessions>0?` · ${transportText(sessions,transport)}`:''}</small>`;
}
function connectionCell(u,m){
  const nodeID=onlineUserRoute()?.[1];
  if(nodeID){
    const connection=nodeConnection(u,nodeID);
    return connection?connectionDetails(connection):'<span class="muted">—</span>';
  }
  const connections=[];
  if(m?.sessions>0){
    const name=state.info?.server_name || state.status?.domain || 'Главный сервер';
    const client=liveClient(u);
    connections.push(connectionDetails({name,sessions:m.sessions,transport:m.transport,ip:client?.ip,country:client?.country}));
  }
  connections.push(...(u.node_connections||[]).map(connectionDetails));
  if(connections.length)return connections.join('');
  const legacyLocations=(u.active_nodes||[]).map(name=>`<small>${escapeHTML(name)}</small>`).join('');
  return connectionAddress(u.last_ip)+legacyLocations||'<span class="muted">—</span>';
}
function bulkBarContent(){const groups=state.groups?.groups||[];return `<div class="bulk-bar"><span class="count">Выбрано ${state.selected.size}</span><span class="spacer"></span><label class="sr-only" for="bulk-group">Группа для перевода</label><select id="bulk-group" aria-label="Группа для перевода">${groups.map(g=>`<option value="${escapeHTML(g.id)}">${escapeHTML(g.name)}</option>`).join('')}</select><button data-bulk="move">Перевести</button><button data-bulk="block">Заблокировать</button><button data-bulk="unblock">Разблокировать</button><button class="danger" data-bulk="delete">Удалить</button><button class="ghost" data-bulk="clear">Снять выбор</button></div>`;}
function refreshBulkBar(){const holder=$('user-list');if(!holder)return;const bar=holder.querySelector('.bulk-bar');if(!state.selected.size){if(bar)bar.remove();}else if(bar)bar.outerHTML=bulkBarContent();else holder.insertAdjacentHTML('afterbegin',bulkBarContent());const all=$('select-all');if(all){const boxes=[...holder.querySelectorAll('[data-select]')];all.checked=boxes.length>0&&boxes.every(b=>b.checked);all.indeterminate=!all.checked&&boxes.some(b=>b.checked);}}
function openRowMenu(button,user){closeRowMenu();const pending=policyStatus(user)[0]==='Не применено';const menu=document.createElement('div');menu.className='row-menu';menu.setAttribute('role','menu');menu.dataset.user=user.id;menu.innerHTML=`<button role="menuitem" data-action="edit" data-id="${escapeHTML(user.id)}">Изменить</button><button role="menuitem" data-action="disconnect" data-id="${escapeHTML(user.id)}">Отключить соединения</button><button role="menuitem" data-menu-subscription="${escapeHTML(user.id)}">Скопировать ссылку подписки</button><button role="menuitem" data-action="apply" data-id="${escapeHTML(user.id)}"${pending?'':' disabled'}>Применить политику</button>`;document.body.appendChild(menu);const box=button.getBoundingClientRect();menu.style.top=Math.min(box.bottom+6,innerHeight-menu.offsetHeight-8)+'px';menu.style.left=Math.max(8,Math.min(box.right-menu.offsetWidth,innerWidth-menu.offsetWidth-8))+'px';button.setAttribute('aria-expanded','true');}
function closeRowMenu(){document.querySelectorAll('.row-menu').forEach(node=>node.remove());document.querySelectorAll('[data-menu][aria-expanded="true"]').forEach(node=>node.setAttribute('aria-expanded','false'));}
function userTable(users){const rows=users.map(u=>{const s=userStatus(u),m=metricsFor(u),pending=policyStatus(u)[0]==='Не применено';return `<tr${state.selected.has(u.id)?' class="is-selected"':''}><td class="check-col"><input type="checkbox" class="user-check" data-select="${escapeHTML(u.id)}"${state.selected.has(u.id)?' checked':''} aria-label="Выбрать ${escapeHTML(u.username)}"></td><td class="user-name">${escapeHTML(u.username)}${u.policy.expires_at?`<small>До ${escapeHTML(new Date(u.policy.expires_at).toLocaleString('ru-RU'))}</small>`:''}${clientLine(u)}</td><td data-label="Статус"><span class="status ${s.cls}"><span class="label">${s.label}</span></span>${pending?'<small class="pending">Не применено</small>':''}</td><td data-label="Когда был в сети">${lastSeenCell(u,m)}</td><td class="user-group-cell" data-label="Группа">${u.group?escapeHTML(u.group.name):'<span class="muted">—</span>'}</td><td class="num" data-label="Расход">${usageCell(u)}</td><td data-label="Подключение">${connectionCell(u,m)}</td><td><div class="row-actions"><button data-action="profile" data-id="${escapeHTML(u.id)}">Ссылка</button><button class="more" data-menu="${escapeHTML(u.id)}" aria-haspopup="true" aria-expanded="false" aria-label="Ещё действия">⋯</button></div></td></tr>`;}).join('');return `${state.selected.size?bulkBarContent():''}<div class="table-wrap"><table class="user-table"><thead><tr><th class="check-col"><input type="checkbox" id="select-all" class="user-check" aria-label="Выбрать всех на странице"></th><th>Пользователь</th><th>Статус</th><th>Когда был в сети</th><th>Группа</th><th class="num">Расход</th><th>Подключение</th><th class="num">Действия</th></tr></thead><tbody>${rows||`<tr><td colspan="8" class="empty">${state.users.length?'Нет пользователей по выбранным условиям.':'Пользователей пока нет. Создайте первого — он появится в списке и получит доступ.'}</td></tr>`}</tbody></table></div>`;}
function kv(label,value,cls=''){return `<div class="kv"><span>${escapeHTML(label)}</span><span class="${cls}">${escapeHTML(value)}</span></div>`;}
function healthBlock(d){
  if(!d)return '<section class="panel"><h2>Работоспособность</h2><p class="empty">Диагностика недоступна. Нажмите «Обновить».</p></section>';
  const badge={ok:'Всё работает',warn:'Требует внимания',error:'Есть проблема'};
  const checked=Date.parse(d.generated_at);
  // «muted» — проверка, которую панель сделать не может; это не неисправность, а пометка.
  return `<section class="panel health-panel"><div class="panel-head"><h2>Работоспособность</h2><span class="${esc(d.verdict)}">${badge[d.verdict]||'—'}</span></div>
    <div class="health-meta"><small>${checked?`Проверено в ${new Date(checked).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}. `:''}Сертификаты подсвечиваются за 14 дней до окончания.</small><button id="diagnostics-recheck">Перепроверить</button></div>
    <ul class="health">${d.checks.map(c=>`<li class="${esc(c.status)}"><strong>${escapeHTML(c.name)}</strong><span class="health-detail">${c.status==='muted'?'<span class="tag">не проверяется</span>':''}${escapeHTML(c.detail)}</span></li>`).join('')}</ul></section>`;
}
const esc = c => ({ok:'ok',warn:'warn',error:'error',muted:'muted'}[c]||c);
const liveTraffic = {previous:null, samples:[], rates:new Map(), current:null};
function resetLiveTraffic(){liveTraffic.previous=null;liveTraffic.samples=[];liveTraffic.rates.clear();liveTraffic.current=null;}
function sampleLiveTraffic(metrics) {
  const at = Date.parse(metrics?.observed_at) || Date.now();
  if (!metrics) {
    liveTraffic.previous=null;liveTraffic.current=null;liveTraffic.rates.clear();
    liveTraffic.samples.push({at,download:null,upload:null});
  } else {
    const counters=new Map();
    for(const row of metrics.clients){
      const old=counters.get(row.username)||{inbound:0,outbound:0};
      counters.set(row.username,{inbound:old.inbound+(row.inbound||0),outbound:old.outbound+(row.outbound||0)});
    }
    const previous=liveTraffic.previous;
    const seconds=previous?(at-previous.at)/1000:0;
    if(previous&&seconds>=0&&seconds<1)return;
    liveTraffic.rates.clear();
    let current=null;
    if(previous&&seconds>=1&&seconds<=45){
      current={download:0,upload:0};
      let compared=0,reset=0;
      for(const [name,now] of counters){
        const old=previous.counters.get(name);
        if(!old)continue; // A newly observed account needs its own baseline.
        compared++;
        // One account's counters drop when one of its sessions closes: that account starts a new
        // baseline, the others still have honest rates. Only a drop everywhere is an engine reset.
        if(now.inbound<old.inbound||now.outbound<old.outbound){reset++;continue;}
        // The endpoint's inbound counter is traffic sent to the client (TrustTunnel's "Incoming").
        const rate={download:(now.inbound-old.inbound)/seconds,upload:(now.outbound-old.outbound)/seconds};
        liveTraffic.rates.set(name,rate);current.download+=rate.download;current.upload+=rate.upload;
      }
      if(compared&&reset===compared)current=null;
    }
    if(!current)liveTraffic.rates.clear();
    liveTraffic.current=current;
    liveTraffic.previous={at,counters};
    liveTraffic.samples.push({at,download:current?.download??null,upload:current?.upload??null});
  }
  liveTraffic.samples=liveTraffic.samples.filter(p=>p.at>=at-15*60*1000).slice(-61);
}
const rateText=value=>value==null?'—':`${bytes(Math.round(value))}/с`;
function liveTrafficChart(){
  const samples=liveTraffic.samples,valid=samples.filter(p=>p.download!=null),latest=valid.at(-1);
  const axis=byteAxis(Math.max(1024,...valid.flatMap(p=>[p.download,p.upload]))*1.05,'/с'),max=axis.max;
  const first=samples[0]?.at||Date.now(),last=samples.at(-1)?.at||first;
  const x=p=>last===first?338:74+(p.at-first)/(last-first)*528;
  const y=v=>182-Math.min(v,max)/max*142;
  const clock=at=>new Date(at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
  const stamp=at=>new Date(at).toLocaleTimeString('ru-RU');
  const series=key=>{
    // A missing sample and a pause longer than two refreshes both break the line: nothing is drawn
    // across time the panel did not measure.
    const segments=[];let points=[],previous=null;
    for(const p of samples){if(p[key]==null||(previous&&p.at-previous>40000)){if(points.length)segments.push(points);points=[];}if(p[key]!=null)points.push(p);previous=p.at;}
    if(points.length)segments.push(points);
    const end=segments.at(-1)?.at(-1);
    return `<g class="${key==='download'?'download_bytes':'upload_bytes'}">${segments.map(points=>`<polyline points="${points.map(p=>`${x(p)},${y(p[key])}`).join(' ')}"/>`).join('')}${end?`<circle cx="${x(end)}" cy="${y(end[key])}" r="3"/>`:''}</g>`;
  };
  const ticks=last===first?[first]:[0,.25,.5,.75,1].map(f=>first+(last-first)*f);
  const hitWidth=Math.max(8,528/Math.max(1,samples.length-1));
  const hits=samples.map(p=>`<rect class="chart-hit" x="${x(p)-hitWidth/2}" y="40" width="${hitWidth}" height="142" data-tip="${escapeHTML(p.download==null?`${stamp(p.at)}|Замер пропущен~—`:`${stamp(p.at)}|${chartNames.download}~${rateText(p.download)}|${chartNames.upload}~${rateText(p.upload)}`)}"/>`).join('');
  // The header keeps the last measured speed; a sample without a rate does not blank it.
  const shown=liveTraffic.current||latest||null;
  const old=!liveTraffic.current&&latest?`<small>замер в ${stamp(latest.at)}</small>`:'';
  return `<section class="panel traffic-chart"><div class="panel-head"><h2>Скорость сейчас</h2><span class="hint">Главный сервер · замер раз в 15 с</span></div>
    <div class="live-rates"><span class="live-download">${chartNames.download} <strong>${rateText(shown?.download)}</strong>${old}</span><span class="live-upload">${chartNames.upload} <strong>${rateText(shown?.upload)}</strong></span></div>
    ${valid.length?`<svg viewBox="0 0 620 222" role="img" aria-label="Скорость VPN за последние 15 минут">
      ${axis.ticks.map(t=>`<line x1="74" x2="602" y1="${y(t.value)}" y2="${y(t.value)}" class="chart-grid"/><text class="chart-value" x="0" y="${y(t.value)+4}">${t.label}</text>`).join('')}
      ${series('download')}${series('upload')}${hits}<line class="chart-cursor" x1="0" x2="0" y1="40" y2="182" data-css="display:none"/>
      ${ticks.map((at,i)=>`<text class="chart-tick" x="${last===first?338:74+(at-first)/(last-first)*528}" y="208" text-anchor="${ticks.length===1?'middle':i===0?'start':i===ticks.length-1?'end':'middle'}">${clock(at)}</text>`).join('')}</svg>`:
      `<p class="empty">${state.metrics?'Собираем замеры. Скорость появится после следующего обновления.':'Метрики недоступны. Ожидаем соединения с сервером.'}</p>`}
    <div class="chart-legend"><span>${chartNames.download}</span><span>${chartNames.upload}</span></div><p class="hint">Средняя скорость между замерами за последние 15 минут; история собирается, пока панель открыта. Разрыв линии — пропущенный замер или сброс счётчиков.</p></section>`;
}
function liveTrafficView(){
  // «Сейчас» — только те, у кого есть подключение, самые быстрые сверху. Остальные — в «Пользователях».
  const online=state.users.map(u=>({u,m:metricsFor(u),rate:liveTraffic.rates.get(u.username)})).filter(row=>row.m?.sessions>0)
    .sort((a,b)=>((b.rate?.download||0)+(b.rate?.upload||0))-((a.rate?.download||0)+(a.rate?.upload||0))||a.u.username.localeCompare(b.u.username,'ru'));
  const offline=state.metrics?state.users.length-online.length:null;
  const speed=rate=>rate?`↓ ${rateText(rate.download)}<span class="rate-up"><span class="rate-sep"> · </span>↑ ${rateText(rate.upload)}</span>`:'<span class="muted">ждём замер</span>';
  const empty=state.metrics?'Сейчас никто не подключён.':'Метрики недоступны. Ожидаем соединения с сервером.';
  return `<section class="panel"><div class="panel-head"><h2>Активные пользователи</h2><span class="hint">по текущей скорости</span></div>
    <div class="table-wrap"><table class="live-traffic-table"><thead><tr><th>Пользователь</th><th>Подключение</th><th class="num">Скорость</th><th class="num">С запуска движка</th></tr></thead><tbody>${online.map(({u,m,rate})=>
      `<tr><td><span class="user-identity"><span class="user-online-dot" aria-hidden="true"></span><strong>${escapeHTML(u.username)}</strong></span></td><td>${presenceCell(u,m)}</td><td class="num live-speed">${speed(rate)}</td><td class="num">${bytes(m.inbound+m.outbound)}</td></tr>`).join('')||`<tr><td colspan="4" class="empty">${empty}</td></tr>`}</tbody></table></div>
    <div class="table-foot"><small>${offline?`Не в сети: ${number(offline)}`:''}</small><a href="#users">Все пользователи →</a></div>
    <p class="hint">Главный сервер. «С запуска движка» — счётчики VPN, не месячный расход. Скорость — средняя между последними замерами; у нового подключения она появится со следующего замера.</p></section>`;
}
const statisticPeriods={'1h':'1ч','6h':'6ч','24h':'24ч','7d':'7д','30d':'30д'};
const chartNames={download:'К клиентам',upload:'От клиентов',online:'Онлайн',cpu:'CPU',memory:'Память',disk:'Диск'};
// Верх шкалы — ровное число в тех же единицах, что и подписи (КиБ/МиБ/ГиБ), а не 14,3 МиБ.
function niceFloat(value){const base=Math.pow(10,Math.floor(Math.log10(Math.max(1,value)))),meter=value/base;for(const step of [1,1.2,1.5,1.8,2,2.2,2.5,2.8,3,3.5,4,4.5,5,6,7,8,9,10])if(meter<=step)return step*base;return 10*base;}
function niceBytes(value){const unit=Math.pow(1024,Math.min(5,Math.max(0,Math.floor(Math.log(Math.max(1,value))/Math.log(1024)))));return niceFloat(value/unit)*unit;}
function statisticsChart(points,key,{percent=false,bars=false,second=null,tone=''}={}){
  // Длинные периоды сервер отдаёт по ~360 интервалов: в столбцах это доли пикселя и «мелкий
  // график». Столбцы группируются так, чтобы каждый был не уже ~9 единиц (около 7 px).
  if(bars&&points.length>90){
    const groups=Math.max(1,Math.round(528/9));
    const size=Math.ceil(points.length/groups);
    const merged=[];
    for(let i=0;i<points.length;i+=size){
      const slice=points.slice(i,i+size);
      const row={at:Math.round((slice[0].at+slice.at(-1).at)/2),from:slice[0].at,to:slice.at(-1).at};
      const own=slice.filter(p=>p[key]!=null);
      row[key]=own.length?own.reduce((sum,p)=>sum+Number(p[key]),0):null;
      if(second)row[second]=slice.some(p=>p[second]!=null)?slice.reduce((sum,p)=>sum+(Number(p[second])||0),0):null;
      merged.push(row);
    }
    points=merged;
  }
  const available=points.filter(p=>p[key]!=null);
  if(!available.length)return '<p class="empty statistics-empty">История ещё не накоплена. Первые замеры появятся после начала сбора метрик.</p>';
  // Столбец потребления показывает интервал целиком: загрузку и отдачу вместе.
  const stack=p=>Number(p[key])+(second?Number(p[second])||0:0);
  const values=bars?available.map(stack):available.map(p=>Number(p[key]));
  const rawMax=Math.max(0,...values);
  if(bars&&rawMax<=0)return '<p class="empty statistics-empty">За выбранный период трафика нет: ни в одном интервале не было передачи.</p>';
  // Одиночный пик не должен сплющивать остальные столбцы, но и простой не должен его прятать:
  // 95-й процентиль считается по ненулевым интервалам, иначе тихие сутки давали шкалу в один байт
  // и все ненулевые столбцы уходили за верх как «выше шкалы».
  const ranked=bars?values.filter(v=>v>0).sort((a,b)=>a-b):[];
  const percentile=ranked.length?ranked[Math.min(ranked.length-1,Math.floor(ranked.length*.95))]:1;
  const axis=bars?byteAxis(percentile*1.08):null;
  const max=percent?100:bars?axis.max:Math.max(3,Math.ceil(rawMax/3)*3);
  const clipped=Boolean(bars&&rawMax>max);
  const first=points[0].at,last=points.at(-1).at;
  const x=p=>first===last?338:74+(p.at-first)/(last-first)*528;
  const y=v=>182-Math.min(Number(v),max)/max*142;
  const label=v=>percent?`${Math.round(v)}%`:bars?bytes(v):number(Math.round(v));
  const stamp=at=>new Date(at*1000).toLocaleString('ru-RU',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
  // Столбец плотной истории — диапазон: подпись показывает его границы, а не одну минуту.
  const clock=at=>new Date(at*1000).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
  const span=p=>p.from==null?stamp(p.at):`${clock(p.from)} – ${clock(p.to)}`;
  // Axis labels as short as the period allows: time within a day, date and time within a week, else the date.
  const day=at=>new Date(at*1000).toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit'});
  const tickText=at=>last-first<=86400?clock(at):last-first<=7*86400?`${day(at)} ${clock(at)}`:day(at);
  const name=chartNames[key]||key;
  const step=points.length>1?528/(points.length-1):528;
  // За длинные периоды точек сотни: столбец уже шага становился долей пикселя, два цвета сливались в муар.
  // Поэтому плотная история рисуется столбцами шириной в шаг (с нахлёстом от шва), редкая — с зазором.
  const dense=bars&&step<4;
  const columnWidth=bars?Math.min(18,Math.max(1,step-(dense?-.4:Math.max(.8,Math.min(2.4,step*.3))))):0;
  const rounded=columnWidth>=3?1:0;
  // Зона наведения шире шага и перекрывает соседние: нужный столбец ищется по близости центра, не по порядку в DOM.
  const hitWidth=Math.max(step,8);
  const toneColor={cpu:'#ae9afa',memory:'#69b7ff'}[tone]||'var(--accent)';
  const hits=points.map(p=>{const rows=[span(p)];if(p[key]!=null)rows.push(`${name}~${label(p[key])}~${toneColor}`);if(second&&p[second]!=null)rows.push(`${chartNames[second]||second}~${bytes(p[second])}~#56c6a6`);return `<rect class="chart-hit" x="${x(p)-columnWidth/2-hitWidth/2}" y="40" width="${hitWidth}" height="142" data-at="${p.at}" data-tip="${escapeHTML(rows.join('|'))}"/>`;}).join('');
  const series=(field,cls)=>{
    let segments=[],segment=[];let previous=null;
    const nominal=(last-first)/Math.max(1,points.length-1);
    for(const p of points){if(p[field]==null||(previous&&p.at-previous>Math.max(150,nominal*2.5))){if(segment.length)segments.push(segment);segment=[];}if(p[field]!=null)segment.push(p);previous=p.at;}
    if(segment.length)segments.push(segment);
    // Линии рисуются без точек: значения конкретного интервала — в подсказке под курсором.
    const markers=false;
    return `<g class="${cls}">${segments.map(ps=>`<polyline points="${ps.map(p=>`${x(p)},${y(p[field])}`).join(' ')}"/>${markers?ps.map(p=>`<circle cx="${x(p)}" cy="${y(p[field])}" r="2"/>`).join(''):''}`).join('')}</g>`;
  };
  const columns=bars?points.map(p=>{
    const down=p[key]==null?null:Number(p[key]);
    if(down==null)return '';
    const up=second?Number(p[second])||0:0,total=down+up,left=x(p)-columnWidth,bottom=y(down),top=y(total);
    // Выше шкалы: столбец светлый на всю высоту, точный пик — в бейдже над графиком.
    if(total>max)return `<g><rect class="bar-clipped" x="${left}" y="40" width="${columnWidth}" height="142"/><path class="chart-peak" d="M${left+columnWidth/2},37 l4,-5 -8,0 z"/></g>`;
    return `<g>${down>0?`<rect class="statistics-download" x="${left}" y="${bottom}" width="${columnWidth}" height="${182-bottom}" rx="${rounded}"/>`:''}${up>0?`<rect class="statistics-upload" x="${left}" y="${top}" width="${columnWidth}" height="${bottom-top}" rx="${rounded}"/>`:''}</g>`;
  }).join(''):series(key,tone?`tone-${tone}`:'download_bytes');
  const ticks=first===last?[points[0]]:[0,.33,.66,1].map(f=>points[Math.round(f*(points.length-1))]);
  // Над графиком без бейджа «выше шкалы» нечего показывать: верхний отступ срезается (fitTrafficCharts).
  return `<svg viewBox="0 0 620 222" role="img"${clipped?'':' data-top="28"'} aria-label="${bars?'Потребление':'История'}: ${escapeHTML(name)}${second?` и ${escapeHTML(chartNames[second]||second)}`:''}">
    <rect class="chart-surface" x="74" y="40" width="528" height="142"/>
    ${(axis?axis.ticks:(percent?[0,.25,.5,.75,1]:[0,1/3,2/3,1]).map(i=>({value:max*i,label:label(max*i)}))).map(t=>`<line x1="74" x2="602" y1="${y(t.value)}" y2="${y(t.value)}" class="chart-grid"/><text class="chart-value" x="0" y="${y(t.value)+4}">${escapeHTML(t.label)}</text>`).join('')}
    ${columns}
    ${hits}
    <line class="chart-cursor" x1="0" x2="0" y1="40" y2="182" data-css="display:none"/>
    ${ticks.map((p,i)=>`<text class="chart-tick" x="${x(p)}" y="211" text-anchor="${i===0?'start':(i===ticks.length-1?'end':'middle')}">${i===0&&last-first<=86400&&day(first)!==day(last)?`${day(p.at)} ${clock(p.at)}`:tickText(p.at)}</text>`).join('')}</svg>
    ${clipped?`<span class="chart-badge">пик ${escapeHTML(bytes(rawMax))} · выше шкалы</span>`:''}`;
}
// Версия Netlane и платформа из категории подписки: «Netlane macOS 0.9.20», «Netlane 0.9.6» (до 0.8.0 без платформы).
function netlaneClient(name){const m=/^Netlane (?:(Windows|macOS) )?(\d+)\.(\d+)\.(\d+)$/.exec(name||'');return m?{platform:m[1]||'',version:m.slice(2).map(Number)}:null;}
const clientTiers=[['Актуальная','var(--accent)','актуальная','tag ok'],['Недавние','#8b96a5','',''],['Устаревшие','#e9bb72','устарела','tag warn'],['Другие приложения','#a99bf3','','']];
// Актуальная — не ниже последнего стабильного релиза; недавние — та же ветка не дальше трёх выпусков.
function clientTier(client,latest){if(!client)return 3;if(!latest||!newerVersion(latest,client.version))return 0;return client.version[0]===latest[0]&&client.version[1]===latest[1]&&latest[2]-client.version[2]<=3?1:2;}
function clientStatistics(report){
  const latest=netlaneVersion('Netlane '+state.clientRelease?.version);
  const clients=(report?.clients||[]).map(c=>({...c,app:netlaneClient(c.name)})).map(c=>({...c,tier:clientTier(c.app,latest)}))
    .sort((a,b)=>b.count-a.count||(a.app&&b.app?(newerVersion(b.app.version,a.app.version)?1:newerVersion(a.app.version,b.app.version)?-1:0):a.app?-1:b.app?1:0)||a.name.localeCompare(b.name,'ru'));
  const total=clients.reduce((n,c)=>n+c.count,0),day=report?.client_day||state.statisticsDay||new Date().toISOString().slice(0,10);
  const tiers=clientTiers.map((t,i)=>clients.filter(c=>(latest?c.tier:(c.app?1:3))===i).reduce((n,c)=>n+c.count,0));
  let offset=0;const circumference=2*Math.PI*63;
  const ring=tiers.map((count,i)=>{if(!count)return '';const length=count/total*circumference;const path=`<circle cx="83" cy="83" r="63" fill="none" stroke="${clientTiers[i][1]}" stroke-width="17" stroke-dasharray="${Math.max(0,length-2)} ${circumference-length+2}" stroke-dashoffset="${-offset}"/>`;offset+=length;return path;}).join('');
  const centre=latest&&total?`<strong>${number(tiers[0])} из ${number(total)}</strong><small>на актуальной<br>${escapeHTML(latest.join('.'))}</small>`:`<strong>${report?number(total):'—'}</strong><small>${tokensWord(total)} за день</small>`;
  const legend=total?`<div class="client-legend">${tiers.map((count,i)=>count?`<span><i class="client-swatch" data-css="background:${clientTiers[i][1]}"></i>${clientTiers[i][0]}<b>${number(count)} · ${(count/total*100).toLocaleString('ru-RU',{maximumFractionDigits:1})}%</b></span>`:'').join('')}</div>`:'';
  const row=c=>{const tier=latest?clientTiers[c.tier]:null;const label=c.app?`Netlane ${c.app.version.join('.')}`:escapeHTML(c.name);
    return `<tr><td><span class="client-name"><i class="client-swatch" data-css="background:${clientTiers[latest?c.tier:(c.app?1:3)][1]}"></i>${label}</span>${c.app?`<span class="client-platform${c.app.platform?'':' unknown'}" title="${c.app.platform?'':'Запрос сделан до обновления панели до 0.8.0: платформа не записана'}">${c.app.platform||'платформа ?'}</span>`:''}${tier&&tier[2]?`<span class="${tier[3]}">${tier[2]}</span>`:''}</td><td class="num">${number(c.count)}</td><td class="num">${shareBar(c.count,total)}</td></tr>`;};
  const unknown=clients.some(c=>c.name==='Не определено');
  return `<section class="panel client-statistics"><div class="panel-head"><h2>VPN-клиенты</h2><label class="statistics-date"><span>День (UTC)</span><input id="statistics-day" type="date" value="${escapeHTML(day)}" max="${new Date().toISOString().slice(0,10)}" min="${new Date(Date.now()-30*86400000).toISOString().slice(0,10)}" aria-label="День статистики VPN-клиентов, UTC"></label></div>
    <p class="hint">Приложения, которые забирали подписку за день. Это не активные подключения.<span class="help" tabindex="0" title="Один токен подписки считается один раз за UTC-день — по User-Agent последнего успешного запроса. Платформа видна с Netlane Server 0.8.0.${unknown?' «Не определено» — приложение не назвало себя.':''}">?</span></p>
    <div class="client-statistics-layout"><div><div class="client-ring"><svg viewBox="0 0 166 166" role="img" aria-label="Версии приложений по токенам подписки"><circle cx="83" cy="83" r="63" fill="none" stroke="var(--border)" stroke-width="17"/>${ring}</svg><div>${centre}</div></div>${latest?legend:''}</div>
    <div class="table-wrap"><table><thead><tr><th>Приложение</th><th class="num">Токены</th><th class="num">Доля</th></tr></thead><tbody>${clients.map(row).join('')||`<tr><td colspan="3" class="empty">${report?'За этот день ещё нет запросов подписки.':'Не удалось загрузить статистику подписок.'}</td></tr>`}</tbody></table></div></div></section>`;
}
// Вкладки «Обзор» и «Сеть». Сеть показывает локации и ноды на тех данных, что панель уже
// собирает: связь, задержка, группы, клиенты главного сервера. Счётчиков интерфейсов нет.
function overviewTabs(){
  const network=location.hash==='#overview/network';
  return `<div class="overview-tabs" role="tablist" aria-label="Раздел обзора">
    <button type="button" role="tab" data-overview-tab="charts" aria-pressed="${network?'false':'true'}">Статистика</button>
    <button type="button" role="tab" data-overview-tab="network" aria-pressed="${network?'true':'false'}">Сеть</button></div>`;
}
function networkView(){
  const nodes=state.nodes?.nodes||[],metrics=state.metrics,info=state.info;
  const onlineUsers=metrics?state.users.filter(u=>metricsFor(u)?.sessions>0).length:null;
  const sessions=metrics?metrics.clients.reduce((sum,client)=>sum+client.sessions,0):null;
  const rows=[{
    id:'main',name:info?.server_name||state.status?.domain||'Главный сервер',domain:state.status?.domain||'—',
    country:info?.server_country||'',role:'главный',online:true,latency:null,version:'',synced:true,
    clients:onlineUsers,sessions,seen:null
  }].concat(nodes.map(node=>({
    id:node.id,name:node.name||node.domain,domain:node.domain,country:node.country||'',role:'нода',
    online:node.online!==false,latency:typeof node.latency==='number'?node.latency:null,
    version:node.endpoint_version||'',synced:Boolean(node.online&&node.applied_revision===state.nodes?.users_revision),
    clients:null,sessions:null,seen:node.last_seen_at||null
  })));
  const reachable=rows.filter(row=>row.online).length;
  const latencies=rows.map(row=>row.latency).filter(value=>value!=null);
  const average=latencies.length?Math.round(latencies.reduce((sum,value)=>sum+value,0)/latencies.length):null;
  const summary=[
    ['Локаций',number(rows.length),'Главный сервер и ноды'],
    ['На связи',`${reachable} из ${rows.length}`,'Проверка синхронизации с панелью'],
    ['Средняя задержка',average==null?'—':`${number(average)} мс`,latencies.length?'Замер панели до нод':'Замеров пока нет'],
    ['VPN-клиентов',onlineUsers==null?'—':number(onlineUsers),sessions==null?'Нет данных':`${number(sessions)} ${connectionsWord(sessions)}`]
  ];
  const cell=(row)=>`<tr>
    <td class="user-name">${row.country?flagImage(row.country)+' ':''}${escapeHTML(row.name)}<small>${escapeHTML(row.role)}</small></td>
    <td data-label="Домен">${escapeHTML(row.domain)}</td>
    <td data-label="Связь" class="${row.online?'ok':'warn'}">${row.online?'На связи':'Нет связи'}${row.seen?`<small>${escapeHTML(ago(row.seen))}</small>`:''}</td>
    <td data-label="Задержка" class="num">${row.latency==null?'—':`${number(row.latency)} мс`}</td>
    <td data-label="Синхронизация" class="${row.role==='главный'?'':row.synced?'ok':'warn'}">${row.role==='главный'?'Источник':row.synced?'Синхронизирована':'Ожидает'}</td>
    <td data-label="Группы"><div class="loc-chips">${row.role==='главный'?'<span class="muted">все</span>':(groupsOf(row.id).length?groupsOf(row.id).map(group=>`<span class="loc-chip">${escapeHTML(group.name)}</span>`).join(''):'<span class="loc-chip all">Все локации</span>')}</div></td>
    <td data-label="Клиентов" class="num">${row.clients==null?'—':number(row.clients)}</td></tr>`;
  return `<section class="strip overview-metrics statistics-metrics">${summary.map(([label,value,detail])=>`<div class="stat"><p>${label}</p><div class="value">${value}</div><small>${escapeHTML(detail)}</small></div>`).join('')}</section>
    <section class="panel"><div class="panel-head"><h2>Локации и ноды</h2><span class="hint">Клиенты показаны для главного сервера</span></div>
    <div class="table-wrap"><table class="user-table network-table"><thead><tr><th>Локация</th><th>Домен</th><th>Связь</th><th class="num">Задержка</th><th>Синхронизация</th><th>Группы</th><th class="num">Клиентов</th></tr></thead>
    <tbody>${rows.map(cell).join('')}</tbody></table></div>
    <p class="hint">Задержка — замер панели до ноды; «Ожидает» значит, что нода ещё не применила текущий список пользователей. Клиенты нод видны в «Обзоре» при выборе локации: панель не собирает их одним запросом по всем нодам.</p></section>`;
}
document.addEventListener('click',event=>{
  const tab=event.target.closest('[data-overview-tab]');
  if(!tab)return;
  const next=tab.dataset.overviewTab==='network'?'#overview/network':'#overview';
  if(location.hash!==next)location.hash=next;
  render();
});
function overview(){
  const report=state.statistics,latest=report?.latest;
  const isNode=state.statisticsNode!=='main';
  const selectedNode=state.nodes?.nodes.find(n=>n.id===state.statisticsNode);
  const locationRows=[{id:'main',name:state.info?.server_name||state.status.domain,country:state.info?.server_country,role:'главный',online:true,latency:null},...(state.nodes?.nodes||[]).map(n=>({id:n.id,name:n.name||n.domain,country:n.country,role:'нода',online:n.online!==false,latency:n.latency??null}))];
    const currentLocation=locationRows.find(r=>r.id===state.statisticsNode)||locationRows[0];
    const locationDot=r=>r.id!=='main'&&!r.online?'location-dot-off':(r.id==='main'?'location-dot-main':'location-dot-on');
    const locationRow=r=>`<button type="button" class="location-row" role="option" data-statistics-location="${escapeHTML(r.id)}" aria-selected="${r.id===state.statisticsNode}"><span class="location-dot ${locationDot(r)}"></span>${flagImage(r.country)}<span class="location-name">${escapeHTML(r.name)}</span><span class="location-meta">${r.online?(r.latency==null?r.role:`${r.role} · ${number(r.latency)} мс`):'не на связи'}</span><svg class="location-check" width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3 7.5 5.8 10 11 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
    const selector=`<div class="statistics-location"><span class="location-label" id="statistics-location-label">Локация</span><div class="location-picker" id="statistics-location-picker"><button type="button" class="location-button" id="statistics-location-button" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="statistics-location-label statistics-location-value"><span class="location-dot ${locationDot(currentLocation)}"></span>${flagImage(currentLocation.country)}<span class="location-name" id="statistics-location-value">${escapeHTML(currentLocation.name)}</span><span class="location-role">${currentLocation.role}</span><svg class="location-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button><div class="location-panel" id="statistics-location-panel" role="listbox" aria-labelledby="statistics-location-label" hidden><p class="location-panel-head">Локации</p>${locationRows.map(locationRow).join('')}<p class="location-panel-foot">↑ ↓ выбор · Enter перейти · Esc закрыть</p></div></div></div>`;
  const fresh=latest&&Date.now()/1000-latest.at<180&&(!isNode||report?.node_online!==false);
  const memory=p=>p.memory_total>0&&p.memory_used!=null?p.memory_used/p.memory_total*100:null;
  const disk=p=>p.disk_total>0&&p.disk_used!=null?p.disk_used/p.disk_total*100:null;
  const pct=v=>v==null?'—':`${v.toLocaleString('ru-RU',{maximumFractionDigits:1})}%`;
  const points=(report?.points||[]).map(p=>({...p,memory:memory(p),disk:disk(p)}));
  const nodeClients=isNode?state.users.map(u=>nodeConnection(u,state.statisticsNode)).filter(Boolean):[];
  const nodeOnline=report?.node_online??selectedNode?.online;
  const count=isNode?(nodeOnline&&(nodeClients.length>0||(fresh&&latest.online!=null))?nodeClients.length:null)
    :(state.metrics?state.users.filter(isOnline).length:null);
  const nodeSessions=nodeClients.every(c=>c.sessions>0)?nodeClients.reduce((sum,c)=>sum+c.sessions,0)
    :fresh&&latest.online===count?latest.connections:null;
  const sessions=isNode?(count==null?null:nodeSessions):state.metrics?.clients.reduce((sum,c)=>sum+c.sessions,0);
  const covered=report?.coverage_24h_seconds||0;
  const total=report?.clients.reduce((sum,c)=>sum+c.count,0);
  const download=points.reduce((n,p)=>n+(p.download||0),0),upload=points.reduce((n,p)=>n+(p.upload||0),0);
  const measured=points.some(p=>p.download!=null);
  const period=statisticPeriods[state.statisticsPeriod]||state.statisticsPeriod;
  const valuesOf=key=>points.map(p=>p[key]).filter(v=>v!=null).map(Number);
  const average=list=>list.length?list.reduce((a,b)=>a+b,0)/list.length:null;
  const peak=list=>list.length?Math.max(...list):null;
  // Мини-график карточки: форма за период, без осей; цифры — в большом графике ниже.
  const spark=(list,color)=>{if(list.length<2)return '';const lo=Math.min(...list),hi=Math.max(...list);return `<svg class="stat-spark" viewBox="0 0 82 34" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="${color}" stroke-width="1.7" points="${list.map((v,i)=>`${(i*82/(list.length-1)).toFixed(1)},${(30-(v-lo)*25/(hi-lo||1)).toFixed(1)}`).join(' ')}"/></svg>`;};
  const diskShare=fresh?disk(latest):null;
  const cards=[
    ['Онлайн сейчас',count==null?'—':number(count),sessions==null?'Нет данных':`${number(sessions)} ${connectionsWord(sessions)}`,spark(valuesOf('online').slice(-36),'var(--accent)')],
    [`Трафик за ${period}`,measured?bytes(download+upload):'—',measured?`Клиентам ${bytes(download)} · от них ${bytes(upload)}`:'Нужны два замера',spark(points.filter(p=>p.download!=null).map(p=>Number(p.download)+(Number(p.upload)||0)),'#56c6a6')],
    ['Диск',pct(diskShare),fresh&&latest.disk_total?`${bytes(latest.disk_used)} из ${bytes(latest.disk_total)}`:'Нет замера',diskShare==null?'':`<span class="stat-meter" aria-hidden="true"><i data-css="width:${Math.min(100,diskShare).toFixed(1)}%"></i></span>`],
    isNode?['Связь с нодой',(report?.node_online??selectedNode?.online)?'На связи':'Нет связи',latest?'Последний замер: '+new Date(latest.at*1000).toLocaleTimeString('ru-RU'):'Обновите агент ноды для сбора метрик','']:['VPN-клиенты',total==null?'—':number(total),'Уникальных токенов за день','']];
  const cpus=valuesOf('cpu'),memories=valuesOf('memory'),online=valuesOf('online');
  const legend=(...items)=>`<div class="chart-legend stat-legend">${items.filter(Boolean).join('')}</div>`;
  const item=(label,value,tone)=>`<span${tone?` class="tone-${tone}"`:''}>${label} <b>${value}</b></span>`;
  const chartPanel=(title,value,chart,foot)=>`<section class="panel traffic-chart"><div class="panel-head"><h2>${title}</h2><strong class="statistics-resource-value">${value}</strong></div>${chart}${foot}</section>`;
  return `<section class="overview-metrics statistics-metrics stat-cards">${cards.map(([label,value,detail,visual],index)=>{
    const content=`<p>${label}</p><div class="value">${value}</div><small>${detail}</small>${visual}`;
    if(index===0 && count!=null){
      const route=isNode?`#users/online/${encodeURIComponent(state.statisticsNode)}`:'#users/online';
      return `<a class="stat online-link" href="${route}" aria-label="Показать пользователей в сети: ${value}">${content}</a>`;
    }
    return `<div class="stat">${content}</div>`;
  }).join('')}</section>
    <div class="statistics-controls">${selector}<div class="statistics-periods" role="group" aria-label="Период статистики">${Object.entries(statisticPeriods).map(([key,label])=>`<button data-statistics-period="${key}" aria-pressed="${state.statisticsPeriod===key}">${label}</button>`).join('')}</div><span class="hint">${latest&&!fresh?'<span class="warn">Последний замер устарел</span> · ':''}${isNode?'замеры примерно раз в минуту':'замеры раз в минуту'}</span></div>
    ${!report?'<p class="error">История статистики недоступна. Нажмите «Обновить».</p>':''}
    <div class="statistics-charts statistics-grid">
    ${chartPanel('Онлайн',count==null?'—':number(count),statisticsChart(points,'online'),legend(online.length?item('Среднее',average(online).toLocaleString('ru-RU',{maximumFractionDigits:1})):'',online.length?item('Пик',number(peak(online))):''))}
    ${chartPanel('Трафик',measured?bytes(download+upload):'—',statisticsChart(points,'download',{bars:true,second:'upload'}),legend(item(chartNames.download,bytes(download),'download'),item(chartNames.upload,bytes(upload),'upload')))}
    ${chartPanel('Загрузка CPU',pct(fresh?latest.cpu:null),statisticsChart(points,'cpu',{percent:true,tone:'cpu'}),legend(cpus.length?item('Среднее',pct(average(cpus)),'cpu'):'',cpus.length?item('Пик',pct(peak(cpus))):'',latest?.cores?`<span>${latest.cores} vCPU</span>`:''))}
    ${chartPanel('Память',pct(fresh?memory(latest):null),statisticsChart(points,'memory',{percent:true,tone:'memory'}),legend(fresh&&latest.memory_total?item('Занято',`${bytes(latest.memory_used)} из ${bytes(latest.memory_total)}`,'memory'):'',memories.length?item('Пик',pct(peak(memories))):''))}
    </div>
    <p class="hint statistics-coverage">За последние 24ч измерено <strong>${Math.floor(covered/3600)} ч ${Math.floor(covered%3600/60)} мин</strong>.${covered<86310?' История неполная: время до установки, перерывы и сбросы счётчиков не восстанавливаются.':''} Графики показывают средние по интервалам, карточки — последний свежий замер. Данные только выбранной локации; для метрик ноды обновите её агент. Память — без освобождаемого файлового кэша.</p>
    ${isNode?'':clientStatistics(report)}
    ${isNode?'':`<details class="overview-live-details overview-fold"><summary><span class="fold-title">Скорость и трафик сейчас</span><span class="fold-meta">${liveSummary()}</span></summary><div class="live-speed-details">${liveTrafficChart()}</div>${liveTrafficView()}</details>
    <details class="overview-history overview-fold"><summary><span class="fold-title">Расход по месяцам</span><span class="fold-meta">${usageSummary()}</span></summary>${trafficChart()}${trafficView()}</details>
    <details class="overview-diagnostics overview-fold"><summary><span class="fold-title">Диагностика сервера</span><span class="fold-meta">${diagnosticsSummary()}</span></summary>${healthBlock(state.diagnostics)}</details>`}`;
}

// Строки справа в заголовках свёрнутых блоков: главное видно без раскрытия.
function liveSummary(){const shown=liveTraffic.current||liveTraffic.samples.filter(p=>p.download!=null).at(-1);if(!shown)return '';const online=state.metrics?state.users.filter(u=>metricsFor(u)?.sessions>0).length:null;return `${online==null?'':`В сети ${number(online)} · `}${chartNames.download.toLowerCase()} ${rateText(shown.download)}`;}
function usageSummary(){const current=(state.usageHistory||[]).find(r=>r.month===utcMonth());if(!current)return '';return `${monthLabel(current.month)}: ${bytes((current.totals.download_bytes||0)+(current.totals.upload_bytes||0))}`;}
function diagnosticsSummary(){const d=state.diagnostics;if(!d)return '';return `<span class="${esc(d.verdict)}">${{ok:'Всё работает',warn:'Требует внимания',error:'Есть проблема'}[d.verdict]||''}</span>`;}

async function loadUsageHistory(usage) {
  if (!usage) return [];
  const months = usage.months.filter(month => month < usage.month).sort().slice(-5);
  const prior = await Promise.allSettled(months.map(month => api('/usage?' + new URLSearchParams({month}))));
  return [...prior.filter(r => r.status === 'fulfilled').map(r => r.value), usage];
}

// «Торренты»: блокировка BitTorrent на главном сервере и нодах (движок закрывает такие соединения).
function policyPanel(){
  const p=state.policy;
  const applied=p&&p.supported?(p.applied===p.block_bittorrent?'':'<p class="hint warn">Сервер ещё применяет настройку.</p>'):'';
  const stats=p&&p.supported?`${kv('Остановлено с запуска движка',`${number(p.blocked_streams)} соединений · ${number(p.blocked_datagrams)} пакетов DHT и трекеров`)}`:'';
  const old=p&&!p.supported?'<p class="hint warn">Движок главного сервера не поддерживает блокировку: обновите сервер.</p>':'';
  return `<section class="panel policy-panel"><div class="panel-head"><h2>Торренты</h2></div>
    <label class="check"><input type="checkbox" id="block-bittorrent"${!p||p.block_bittorrent?' checked':''}${p?'':' disabled'}>Блокировать скачивание торрентов через VPN</label>
    <p class="hint">Закрываются соединения BitTorrent, DHT и запросы к трекерам — на главном сервере и всех нодах. Клиент с обязательным шифрованием и HTTPS-трекером может пройти, но без DHT почти не находит пиров. Защищает сервер от жалоб правообладателей хостеру.</p>
    ${applied}${old}${stats}<p class="error" id="policy-error"></p></section>`;
}
async function loadPolicy(){
  try{state.policy=await api('/policy');}catch(error){return;}
  const panel=document.querySelector('.policy-panel');
  if(panel)panel.outerHTML=policyPanel();
}
document.addEventListener('change',event=>{
  if(event.target.id!=='block-bittorrent')return;
  const box=event.target,want=box.checked;box.disabled=true;
  api('/policy',{method:'PUT',body:JSON.stringify({block_bittorrent:want})})
    .then(next=>{state.policy=next;const panel=document.querySelector('.policy-panel');if(panel)panel.outerHTML=policyPanel();})
    .catch(error=>{box.checked=!want;box.disabled=false;const e=$('policy-error');if(e)e.textContent=error.message;});
});

function securityView() {
  return `<div class="split">
    <section class="panel"><div class="panel-head"><h2>Пароль администратора</h2></div>
      <p>После смены пароля потребуется повторный вход в других сеансах панели.</p>
      <div class="dialog-actions"><button class="primary" id="change-password" type="button">Сменить пароль</button></div>
    </section>
    <section class="panel"><div class="panel-head"><h2>Двухфакторная аутентификация</h2></div>
      <div id="factor-settings" aria-live="polite"><p>Загружаем состояние 2FA…</p></div>
    </section>
    <section class="panel"><div class="panel-head"><h2>Сеансы</h2></div>
      <div id="session-list" aria-live="polite"><p>Загружаем сеансы…</p></div>
    </section>
  </div>`;
}
// Где открыта панель: сеанс заканчивается через 8 ч после входа или после 2 ч без действий.
async function loadSessions() {
  const target = $('session-list');
  if (!target) return;
  try {
    const out = await api('/auth/sessions');
    if (!target.isConnected) return;
    const rows = out.sessions.map(x => `<li><strong>${x.current ? 'Этот браузер' : escapeHTML(x.agent || 'Неизвестный браузер')}</strong><br><small>IP ${escapeHTML(x.ip || '—')} · вход ${escapeHTML(new Date(x.created_at).toLocaleString('ru-RU'))} · активность ${escapeHTML(ago(x.last_seen_at))}</small></li>`).join('');
    const others = out.sessions.filter(x => !x.current).length;
    target.innerHTML = `<ul class="session-list">${rows}</ul><p class="hint">Сеанс завершается через 8 ч после входа или после ${number(out.idle_minutes / 60)} ч без действий.</p>` +
      (others ? `<div class="dialog-actions"><button type="button" class="danger" id="logout-others">Выйти на других устройствах (${number(others)})</button></div>` : '');
  } catch (error) {
    if (target.isConnected) target.textContent = error.message;
  }
}
document.addEventListener('click', event => {
  const button = event.target.closest('#logout-others');
  if (!button) return;
  run(button, async () => {
    await api('/auth/sessions/logout-others', {method:'POST'});
    await loadSessions();
  });
});
function flagOf(code){return /^[A-Z]{2}$/.test(code||'')?String.fromCodePoint(...[...code].map(c=>0x1F1E6+c.charCodeAt(0)-65)):'';}
function identityForm(i){if(!i)return '';const name=i.server_name||'',country=i.server_country||'';return `<section class="panel identity"><div class="panel-head"><h2>Название в профилях</h2></div><form id="server-identity"><div class="fields"><label>Название сервера<input name="name" maxlength="64" value="${escapeHTML(name)}" placeholder="${escapeHTML(i.domain||'')}" autocomplete="off"><small>Так сервер называется в клиентах. Пусто — клиенты показывают домен.</small></label><label>Страна<input name="country" maxlength="2" pattern="[A-Za-z]{2}" value="${escapeHTML(country)}" placeholder="NL" autocomplete="off"><small>Код ISO из двух букв — по нему клиенты рисуют флаг ${flagImage(country)}.</small></label></div><p class="hint">Изменение касается новых профилей: выданные ссылки обновятся после повторного импорта.</p><p id="identity-error" class="error" role="alert"></p><div class="dialog-actions"><button type="submit" class="primary">Сохранить</button></div></form></section>`;}
// Канал обновлений: панель показывает опубликованную версию и текущий этап установки.
let updateOffline=false;
// Установку делает обновлятор от root, поэтому здесь только запрос и чтение его отчёта.
// Шаги в том порядке, в каком их проходит netlane-update; ещё не начатые показываются серыми.
const updateSteps=[['requested','Запрос отправлен'],['accepted','Обновление запущено'],['channel','Канал обновлений'],['download','Скачивание комплекта'],['verify','Контрольная сумма'],['unpack','Проверка программ'],['backup','Резервная копия'],['install','Установка'],['restart','Перезапуск служб'],['health','Проверка работы'],['finish','Служебные файлы'],['done','Готово']];
function updateStageText(u){
  const p=u.progress;
  if(p?.stage==='requested')return p.waiting>20?`Запрос отправлен ${p.waiting} с назад, обновление ещё не запустилось`:'Запрос отправлен, ждём запуска обновления';
  if(p?.stage==='done')return (p.version?p.version+' установлена':'обновление установлено')+(p.detail?' · '+p.detail:'');
  if(p?.stage==='failed'){const at=updateSteps.find(([id])=>id===(p.failed_stage||(p.steps||[]).slice(-1)[0]?.stage));return at?`остановилось на шаге «${at[1]}»`:'обновление остановилось';}
  if(p?.message)return p.message+(p.detail?' · '+p.detail:'');
  return 'Обновление запущено';
}
function updatePercent(u){
  if(u.progress&&typeof u.progress.percent==='number')return u.progress.percent;
  return u.progress?.stage==='failed'?100:3;
}
function clock(seconds){return new Date(seconds*1000).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'});}
// Список шагов: что сделано, что идёт сейчас, где остановилось.
function updateStepList(u){
  const p=u.progress;if(!p)return '';
  const reported=(p.steps||[]).slice();
  if(p.stage==='requested')reported.push({stage:'requested',message:'Запрос отправлен',detail:p.waiting>0?`${p.waiting} с назад`:'',at:p.at});
  const failed=p.stage==='failed'?(p.failed_stage||reported[reported.length-1]?.stage):'';
  const finished=p.stage==='done';
  const seen=new Map(reported.map((step,i)=>[step.stage,{...step,next:reported[i+1]?.at}]));
  const last=reported[reported.length-1]?.stage;
  // Шаги до первого сообщённого не показываем: ручной запуск по SSH начинается без запроса.
  const firstIndex=Math.max(0,updateSteps.findIndex(([id])=>seen.has(id)));
  const rows=updateSteps.slice(firstIndex).filter(([id])=>!(finished&&!seen.has(id)&&id!=='done')&&!(failed&&!seen.has(id))).map(([id,label])=>{
    const step=seen.get(id);
    let mark='pending';
    if(id==='done'&&finished)mark='done';
    else if(step&&id===failed)mark='failed';
    else if(step&&(id!==last||finished))mark='done';
    else if(step)mark='current';
    const text=step?.message&&step.message!==label?step.message:label;
    const took=step?.next&&step.next-step.at>=1?` · ${step.next-step.at} с`:'';
    return `<li class="update-step is-${mark}"><span class="update-step-mark" aria-hidden="true"></span><span class="update-step-text"><strong>${escapeHTML(text)}</strong>${step?.detail?`<small>${escapeHTML(step.detail)}</small>`:''}</span><span class="update-step-time">${step?.at?escapeHTML(clock(step.at)+took):''}</span></li>`;
  }).join('');
  return `<ol class="update-steps" aria-label="Шаги обновления">${rows}</ol>`;
}
function updateBar(u){
  // Пока панель перезапускается, соединения нет: показываем это, а не замершую полосу.
  const offline=updateOffline&&!(u.progress&&u.progress.stage!=='requested');
  const failed=u.progress?.stage==='failed',done=u.progress?.stage==='done';
  const percent=offline?Math.max(85,updatePercent(u)):Math.max(0,Math.min(100,updatePercent(u)));
  const waiting=u.progress?.stage==='requested'&&u.progress.waiting>30
    ?`<p class="hint">Обновление не запустилось за ${u.progress.waiting} с. На сервере его запускает служба <code>trusttunnel-update</code>; запустите её по SSH: <code>systemctl start trusttunnel-update.service</code>. Журнал: <code>journalctl -u trusttunnel-update -n 50</code>.</p>`
    :'';
  const failure=failed?`<p class="hint">Причина: ${escapeHTML(u.progress.message||'неизвестна')}. Если программы успели поменяться, обновлятор вернул прежнюю версию. Журнал: <code>journalctl -u trusttunnel-update -n 80</code>.</p>`:'';
  return `<div class="update-progress" role="status" aria-live="polite">
    <div class="update-bar${failed?' is-failed':''}${done?' is-done':''}"><span data-css="width:${percent}%"></span></div>
    <p class="update-stage"><strong>${failed?'Не удалось':done?'Готово':percent+'%'}</strong> · ${escapeHTML(offline?'Панель перезапускается, ждём ответа':updateStageText(u))}</p>${updateStepList(u)}${waiting}${failure}</div>`;
}
function updateCard(){
  const u=state.updates;
  if(!u)return '<section class="panel update-panel"><h2>Обновление панели</h2><p class="empty">Проверка обновлений недоступна. Нажмите «Обновить».</p></section>';
  const current=kv('Установлена',u.current||'—');
  const stage=u.progress?.stage;
  if(stage==='failed')return `<section class="panel update-panel"><h2>Обновление панели</h2>${current}${u.latest?kv('Опубликована',u.latest):''}${updateBar(u)}<div class="update-actions"><button class="primary" data-update-apply="${escapeHTML(u.latest||'')}">Повторить обновление</button></div></section>`;
  if(stage==='done'&&!state.updating)return `<section class="panel update-panel"><h2>Обновление панели</h2>${current}${updateBar(u)}</section>`;
  const running=Boolean(u.progress||state.updating);
  if(running)return `<section class="panel update-panel"><h2>Обновление панели</h2>${current}${u.latest?kv('Опубликована',u.latest):''}${updateBar(u)}</section>`;
  if(!u.reachable)return `<section class="panel update-panel"><h2>Обновление панели</h2>${current}<p class="hint">Канал обновлений не ответил: у сервера нет выхода в интернет или GitHub недоступен. Обновление по SSH: <code>netlane-update</code>.</p></section>`;
  if(!u.available)return `<section class="panel update-panel"><h2>Обновление панели</h2>${current}<p class="hint">Опубликована ${escapeHTML(u.latest)} — установлена последняя версия.</p></section>`;
  const notes=u.notes?`<p class="hint">${escapeHTML(u.notes)}</p>`:'';
  const link=u.notes_url?`<p class="hint"><a href="${escapeHTML(u.notes_url)}" target="_blank" rel="noreferrer">Примечания выпуска ${escapeHTML(u.latest)}</a></p>`:'';
  const slow=u.can_apply&&u.instant_start===false?`<p class="hint">Обновление начнётся в течение двух минут после нажатия. Чтобы оно начиналось сразу, один раз выполните по SSH <code>sudo netlane-update --check</code>.</p>`:'';
  const action=u.can_apply?`${slow}<div class="update-actions"><button class="primary" data-update-apply="${escapeHTML(u.latest)}">Обновить до ${escapeHTML(u.latest)}</button></div>`:`<p class="hint">Панель не может установить обновление сама. Один раз выполните по SSH <code>sudo netlane-update --check</code> — он включит запуск обновлений из панели, дальше версии ставятся кнопкой.</p>`;
  return `<section class="panel update-panel"><h2>Обновление панели</h2>${current}${kv('Опубликована',u.latest)}${notes}${link}${action}</section>`;
}
// Ход обновления, начатого в другой вкладке или до перезагрузки страницы: опрашиваем чаще обычного.
setInterval(async()=>{
  const stage=state.updates?.progress?.stage;
  if(!state.csrf||state.updating||document.hidden||!stage||stage==='done'||stage==='failed')return;
  try{const next=await api('/updates');state.updates=next;if(state.view==='server')$('content').innerHTML=serverView();paintVersion();}catch(error){}
},2000);
function serverView(){const i=state.info;return `${identityForm(i)}${policyPanel()}<div class="split"><section class="panel"><h2>Параметры панели</h2>${kv('Домен',i?.domain??'—')}${kv('Порт панели',i?.panel_listen??'—')}${kv('Метрики',i?.metrics_listen??'—')}${kv('Управляемый endpoint',i?.control_socket?i.control_socket:'не настроен',i?.control_socket?'':'muted')}</section><section class="panel"><h2>Обслуживание</h2>${kv('Последняя резервная копия',i?.backup?ago(i.backup.at)+' · '+(i.backup.bytes/1048576).toFixed(1).replace('.',',')+' МБ':'ещё не было',i?.backup?'':'muted')}${kv('Шифрование копий',i?.backup?(i.backup.encrypted?'age, ключ у владельца':'нет — ключи в архиве открыты'):'—',i?.backup&&!i.backup.encrypted?'warn':'')}<p class="hint">Панель не имеет прав менять DNS, сертификаты и службы: обслуживание выполняется по SSH от root. Порядок и команды описаны в документации установки.</p></section></div><section class="panel site-card"><h2>Сайт-заглушка</h2><p class="muted">Страница, которую видит любой, кто открывает адрес сервера в браузере. Стандартная одинакова у всех установок Netlane, поэтому лучше поставить свою. У каждой ноды она своя: «Ноды» → «Сайт».</p><button data-site="main">Настроить</button></section>${updateCard()}`;}
const auditLabels={'node.invite_created':'Создано приглашение ноды','node.joined':'Нода подключена','node.rejoined':'Нода подключена заново','user.access_rotated':'Доступ сменён: новые пароль и ссылка','node.deleted':'Нода удалена','subscription.created':'Создана ссылка подписки','subscription.rotated':'Ссылка подписки перевыпущена','subscription.settings_updated':'Правила и DNS подписок обновлены','user.created':'Пользователь создан','user.delete_requested':'Запрошено удаление','user.deleted':'Пользователь удалён','user.policy_updated':'Политика изменена','user.policy_applied':'Политика применена','user.apply_requested':'Запрошено применение','user.disconnect_requested':'Запрошено отключение транспортных соединений','user.profile_exported':'Выдан профиль подключения','auth.login':'Вход администратора','admin.password_changed':'Пароль администратора изменён','admin.2fa_enable':'2FA включена','admin.2fa_disable':'2FA отключена','admin.2fa_reset':'2FA выключена на сервере (reset-2fa)','admin.2fa_rotate':'Резервные коды обновлены','auth.login_failed':'Неудачный вход','auth.second_factor_failed':'Верный пароль, но неверный код 2FA','auth.sessions_revoked':'Завершены другие сеансы','policy.bittorrent_blocked':'Торренты заблокированы','policy.bittorrent_allowed':'Торренты разрешены','panel.update_started':'Запущено обновление панели','server.updated':'Сервер изменён','user.group':'Пользователь перенесён в группу','group.create':'Группа создана','group.rename':'Группа переименована','group.locations':'Локации группы изменены','group.delete':'Группа удалена','node.updated':'Нода изменена','site.updated':'Сайт-заглушка изменён','site.reset':'Возвращён стандартный сайт-заглушка'};
// Administrator events (login, password change) record the client address, not a user.
const auditByAddress=a=>a.startsWith('auth.')||a.startsWith('admin.')||a==='panel.update_started';
function auditTarget(e){if(auditByAddress(e.action))return{text:'IP '+e.target,user:''};if(e.action.startsWith('group.')&&e.action!=='group.create'){const group=(state.groups?.groups||[]).find(g=>g.id===e.target);return{text:group?'Группа «'+group.name+'»':e.target,user:''};}if(e.action==='group.create')return{text:'Группа «'+e.target+'»',user:''};if(e.action.startsWith('site.')&&e.target==='main')return{text:'Главный сервер',user:''};if(e.action.startsWith('node.')||e.action.startsWith('site.')||e.action==='server.updated'||e.action==='subscription.settings_updated'){const node=(state.nodes?.nodes||[]).find(n=>n.id===e.target);return{text:node?node.name:e.target,user:''};}const name=(state.users.find(u=>u.id===e.target)||{}).username||e.target;return{text:name,user:name};}
// The subscription records the application version but may omit its platform.
function netlaneVersion(client){const m=/^Netlane (?:(?:Windows|macOS) )?(\d+)\.(\d+)\.(\d+)$/.exec(client||'');return m?m.slice(1).map(Number):null;}
function newerVersion(a,b){for(let i=0;i<3;i++){if(a[i]!==b[i])return a[i]>b[i];}return false;}
function clientLine(u){if(!u.client)return '';const v=netlaneVersion(u.client),best=netlaneVersion('Netlane '+state.clientRelease?.version);const old=v&&best&&newerVersion(best,v);const when=u.client_day?` · ${new Date(u.client_day+'T00:00:00Z').toLocaleDateString('ru-RU')}`:'';return `<small class="client${old?' outdated':''}" title="Приложение, которое последним забирало подписку${old?'; есть версия '+best.join('.'):''}">${escapeHTML(u.client)}${old?' — устарел':''}${when}</small>`;}
// QR codes come from the panel as SVG data URIs (img-src 'self' data: in the CSP).
function setQR(id,src){const img=$(id);if(!img)return;if(src&&src.startsWith('data:image/svg+xml;base64,')){img.src=src;img.hidden=false;}else{img.removeAttribute('src');img.hidden=true;}}
function auditEvents(){const newest=state.audit?state.audit.events:[];const floor=newest.length?newest[newest.length-1].id:Infinity;return newest.concat((state.auditOlder||[]).filter(e=>e.id<floor));}
function auditMore(){const older=state.auditOlder||[];return older.length?state.auditOlderMore:!!state.audit?.more;}
function auditView(){var ev=auditEvents(),fa=state.auditFilterAction,fu=state.auditFilterUser;var actions=[],users=[];for(var i=0;i<ev.length;i++){var e=ev[i],uname=auditTarget(e).user;if(actions.indexOf(e.action)<0)actions.push(e.action);if(uname&&users.indexOf(uname)<0)users.push(uname);}var list=ev.filter(function(e){var uname=auditTarget(e).user;return (!fa||e.action===fa)&&(!fu||uname===fu);});var html='<div class="toolbar audit-toolbar"><label>Действие<select id="audit-action"><option value="">Любое</option>';actions.forEach(function(a){html+='<option value="'+escapeHTML(a)+'"'+(a===fa?' selected':'')+'>'+escapeHTML(auditLabels[a]||a)+'</option>';});html+='</select></label><label>Пользователь<select id="audit-user"><option value="">Любой</option>';users.forEach(function(u){html+='<option value="'+escapeHTML(u)+'"'+(u===fu?' selected':'')+'>'+escapeHTML(u)+'</option>';});html+='</select></label><p class="muted">'+list.length+' событий</p></div><p class="hint">Пароли и профили в журнал не записываются.</p><div class="table-wrap"><table class="audit-table"><thead><tr><th>Время</th><th>Действие</th><th>Администратор</th><th>Объект</th></tr></thead><tbody>';list.forEach(function(e){var uname=auditTarget(e).text;html+='<tr><td class="audit-time">'+escapeHTML(new Date(e.happened_at).toLocaleString('ru-RU'))+'</td><td class="audit-action">'+escapeHTML(auditLabels[e.action]||e.action)+'</td><td>'+escapeHTML(e.actor)+'</td><td class="audit-target">'+escapeHTML(uname)+'</td></tr>';});if(!list.length)html+='<tr><td colspan="4" class="empty">Событий по выбранным фильтрам нет.</td></tr>';html+='</tbody></table></div>';if(auditMore())html+='<div class="table-more"><button type="button" class="secondary" id="audit-more">Показать более ранние</button></div>';return html;}
function hasNodes(){return !!state.nodes?.nodes.length;}
function ago(stamp){if(!stamp)return 'ещё не было';const s=Math.max(0,(Date.now()-Date.parse(stamp))/1000);if(s<60)return 'только что';if(s<3600)return Math.round(s/60)+' мин назад';if(s<86400)return Math.round(s/3600)+' ч назад';return new Date(stamp).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});}
function groupsOf(locationID){return (state.groups?.groups||[]).filter(g=>!g.locations.length||g.locations.includes(locationID));}
// The node's Netlane release from its last report, marked when it differs from the panel's own.
function nodeRelease(node){
  if(!node.agent_version)return '<span class="warn" title="Нода не сообщает версию: обновите её">до 0.8.4</span>';
  const panel=state.updates?.current;
  if(/^\d+\.\d+\.\d+$/.test(panel||'')&&panel!==node.agent_version)return `<span class="warn" title="На панели ${escapeHTML(panel)}">${escapeHTML(node.agent_version)}</span>`;
  return escapeHTML(node.agent_version);
}
function nodesView(){const n=state.nodes;if(!n)return '<section class="panel"><h2>Ноды</h2><p class="empty">Список нод недоступен. Нажмите «Обновить».</p></section>';const rows=n.nodes.map(x=>{const synced=x.online&&x.applied_revision===n.users_revision;const icon=flagImage(x.country);return `<tr><td>${icon?icon+' ':''}${escapeHTML(x.name||x.domain)}</td><td>${escapeHTML(x.domain)}</td><td class="${x.online?'ok':'warn'}">${x.online?'На связи':'Нет связи'}<small>${escapeHTML(ago(x.last_seen_at))}</small></td><td class="${synced?'ok':'warn'}">${synced?'Синхронизирована':'Ожидает'}</td><td><div class="loc-chips">${groupsOf(x.id).length?groupsOf(x.id).map(g=>`<span class="loc-chip">${escapeHTML(g.name)}</span>`).join(''):'<span class="muted">—</span>'}</div></td><td>${nodeRelease(x)}</td><td><div class="actions"><button data-node-groups="${escapeHTML(x.id)}">Группы</button><button data-node-detail="${escapeHTML(x.id)}">Подробнее</button><button data-site="${escapeHTML(x.id)}">Сайт</button><button data-node-edit="${escapeHTML(x.id)}">Изменить</button><button data-node-delete="${escapeHTML(x.id)}">Удалить</button></div></td></tr>`;}).join('');return `<div class="toolbar"><p class="muted">Главный сервер раздаёт пользователей нодам. Пользователь один и тот же во всех локациях.</p><button id="node-add" class="primary">Добавить ноду</button></div><div class="table-wrap"><table class="node-table"><thead><tr><th>Локация</th><th>Домен</th><th>Связь</th><th>Синхронизация</th><th>Группы</th><th>Версия</th><th class="num">Действия</th></tr></thead><tbody>${rows||'<tr><td colspan="8" class="empty">Нод пока нет. Добавьте VPS в другой стране — пользователи получат его в подписке.</td></tr>'}</tbody></table></div><p class="hint">Пока есть ноды, месячная квота недоступна: каждая нода считает трафик отдельно. Расход в «Обзоре» → «История расхода по месяцам» суммируется по всем локациям.</p>`;}
function groupLocationLabels(locations){if(!locations.length)return '<span class="loc-chip all">Все локации, включая новые</span>';return locations.map(id=>{const node=state.nodes?.nodes?.find(n=>n.id===id);const label=node?flagImage(node.country)+' '+escapeHTML(node.name||node.domain):'Локация удалена';return `<span class="loc-chip">${label}</span>`;}).join('');}
function groupsView(){const data=state.groups;if(!data)return '<section class="panel"><h2>Группы</h2><p class="empty">Список групп недоступен. Нажмите «Обновить».</p></section>';const groups=data.groups||[];const rows=groups.map(g=>`<tr><td class="user-name">${escapeHTML(g.name)}${g.default?'<small>Группа по умолчанию</small>':''}</td><td><div class="loc-chips">${groupLocationLabels(g.locations||[])}</div></td><td class="num" data-label="Участники">${g.members}</td><td><div class="actions"><button data-group-edit="${escapeHTML(g.id)}">Изменить</button>${g.default||g.members>0?'':`<button data-group-delete="${escapeHTML(g.id)}">Удалить</button>`}</div></td></tr>`).join('');return `<div class="toolbar"><p class="muted">Группа определяет, какие локации доступны её участникам. У пользователя одна группа; нода обслуживает участников привязанных к ней групп.</p><button id="group-add" class="primary">Создать группу</button></div><div class="table-wrap"><table class="user-table groups-table"><thead><tr><th>Группа</th><th>Локации</th><th class="num">Участники</th><th class="num">Действия</th></tr></thead><tbody>${rows||'<tr><td colspan="4" class="empty">Групп пока нет. Создайте первую — в неё можно перевести пользователей.</td></tr>'}</tbody></table></div><p class="hint">Группу с участниками удалить нельзя: сначала переведите их. Группа без локаций покрывает всё, включая ноды, добавленные позже.</p>`;}
function openGroupEditor(group=null){const dialog=$('group-editor'),f=$('group-form'),nodes=state.nodes?.nodes||[],assigned=new Set(group?.locations||[]);state.editingGroup=group;$('group-editor-title').textContent=group?`Группа ${group.name}`:'Новая группа';f.elements.name.value=group?.name||'';$('group-locations').innerHTML=nodes.length?nodes.map(n=>`<label class="check"><input type="checkbox" value="${escapeHTML(n.id)}"${assigned.has(n.id)?' checked':''}>${flagImage(n.country)} ${escapeHTML(n.name||n.domain)}</label>`).join(''):'<p class="hint">Нод пока нет. Группа без локаций покрывает всё, включая добавленные позже.</p>';const remove=$('delete-group');remove.hidden=!group;remove.disabled=!group||group.default||group.members>0;remove.title=!group?'':group.default?'Группу по умолчанию удалить нельзя.':group.members>0?`В группе ${group.members} участников — сначала переведите их в другую группу.`:'';$('group-error').textContent='';dialog.showModal();}
// Подвал навигации: установленная версия и, если есть, доступное обновление — ссылкой на «Сервер».
function paintVersion(){
  const box=$('panel-version'),u=state.updates;
  if(!box)return;
  if(!u)return void (box.textContent='');
  if(u.available&&u.latest)box.innerHTML=`Версия ${escapeHTML(u.current||'—')} · <a href="#server">обновление ${escapeHTML(u.latest)}</a>`;
  else box.textContent=u.current?`Версия ${u.current}`:'';
}
function render(){if(!state.status)return;const titles={overview:'Обзор',users:'Пользователи',groups:'Группы',nodes:'Ноды',server:'Сервер',audit:'Журнал',security:'Безопасность',routing:'Маршрутизация'};const onlineRoute=onlineUserRoute();state.view=onlineRoute?'users':Object.hasOwn(titles,location.hash.slice(1))?location.hash.slice(1):'overview';$('page-title').textContent=titles[state.view];$('page-caption').textContent=state.view==='overview'?`Обновлено ${state.loadedAt?.toLocaleTimeString('ru-RU')||'—'} · автообновление каждые 15 с`:`Обновлено ${state.loadedAt?.toLocaleTimeString('ru-RU')||'—'}`;paintVersion();$('create-user').hidden=state.view!=='users';document.querySelectorAll('nav a').forEach(a=>{if(a.hash==='#'+state.view)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});if(state.view==='overview')$('content').innerHTML=overviewTabs()+(location.hash==='#overview/network'?networkView():overview());if(state.view==='server'){$('content').innerHTML=serverView();loadPolicy();}if(state.view==='audit')$('content').innerHTML=auditView();if(state.view==='groups')$('content').innerHTML=groupsView();if(state.view==='nodes')$('content').innerHTML=nodesView();if(state.view==='routing'){$('content').innerHTML=sharedRulesPage();loadSharedSettings();}if(state.view==='security'){$('content').innerHTML=securityView();loadFactorStatus();loadSessions();}if(state.view==='users'){if(!$('search'))$('content').innerHTML=`<div class="toolbar"><label><span class="sr-only">Поиск пользователя</span><input id="search" type="search" placeholder="Поиск по имени" aria-label="Поиск по имени"></label><select id="user-filter" aria-label="Доступ"><option value="all">Все пользователи</option><option value="online">В сети</option><option value="enabled">Разрешён доступ</option><option value="disabled">Отключены</option><option value="pending">Не применены</option><option value="expired">Срок истёк</option><option value="exhausted">Квота исчерпана</option></select><select id="user-group" aria-label="Группа"><option value="all">Все группы</option></select><select id="user-sort" aria-label="Порядок пользователей"><option value="recent">Сначала новые</option><option value="name">По имени · А–Я</option></select><p id="user-count"></p></div><div id="user-list"></div>`;if(onlineRoute)$('user-filter').value='online';filterUsers();}}
function syncGroupFilter(){const select=$('user-group');if(!select)return;const groups=state.groups?.groups||[];const signature=groups.map(g=>g.id+':'+g.name).join('|');if(select.dataset.signature===signature)return;const current=select.value;select.dataset.signature=signature;select.innerHTML='<option value="all">Все группы</option>'+groups.map(g=>`<option value="${escapeHTML(g.id)}">${escapeHTML(g.name)}</option>`).join('');select.value=groups.some(g=>g.id===current)?current:'all';}
let userSort = 'recent';
try { if (localStorage.getItem('netlane.userSort') === 'name') userSort = 'name'; } catch {}
function filterUsers(){syncGroupFilter();$('user-sort').value=userSort;const query=$('search').value.toLowerCase(),filter=$('user-filter').value,group=$('user-group')?.value||'all';const nodeID=onlineUserRoute()?.[1],node=state.nodes?.nodes.find(n=>n.id===nodeID);const scope=nodeID?state.users.filter(u=>nodeConnection(u,nodeID)):state.users;const users=scope.filter(u=>u.username.toLowerCase().includes(query)&&(group==='all'||(u.group?.id||'')===group)&&(filter==='all'||filter==='online'&&(nodeID||isOnline(u))||filter==='enabled'&&u.policy.enabled||filter==='disabled'&&!u.policy.enabled||filter==='pending'&&policyStatus(u)[0]==='Не применено'||filter==='expired'&&policyStatus(u)[0]==='Срок истёк'||filter==='exhausted'&&policyStatus(u)[0]==='Квота исчерпана'));
  const nameOrder=(a,b)=>a.username.localeCompare(b.username,'ru',{numeric:true});
  users.sort(userSort==='name' ? nameOrder : (a,b)=>(Date.parse(b.created_at)||0)-(Date.parse(a.created_at)||0)||nameOrder(a,b));
  const locationLabel=nodeID?`${node?.name||node?.domain||'Нода'} · `:'';
  $('user-count').textContent=`${locationLabel}${users.length} из ${scope.length}`;$('user-list').innerHTML=userTable(users);}
function refreshView(){
  const expanded=[...$('content').querySelectorAll('.overview-history[open],.overview-diagnostics[open],.overview-live-details[open]')].map(panel=>panel.className);
  render();
  for(const panel of $('content').querySelectorAll('details'))if(expanded.includes(panel.className))panel.open=true;
  fitTrafficCharts();
}
function fitTrafficCharts(){
  for(const svg of document.querySelectorAll('.traffic-chart svg')){
    const shown=svg.clientWidth,tall=svg.clientHeight||222;
    if(shown<120)continue;
    // The drawing is 222 units high (less the empty top a chart without a badge marks with data-top); a
    // shorter box (190 px in «Ресурсы сервера») would scale the whole picture down and leave empty sides,
    // so the width in drawing units follows the box's proportions.
    const top=Number(svg.dataset.top)||0,high=222-top;
    const width=shown*high/tall;
    // The plot starts right after the widest value label instead of a fixed 80 units.
    const labels=[...svg.querySelectorAll('text.chart-value')];
    let widest=0;for(const t of labels){try{widest=Math.max(widest,t.getComputedTextLength());}catch(e){}}
    const left=Math.max(36,Math.ceil(widest)+16),right=12,plot=width-left-right;
    const x=value=>left+(Number(value)-74)*plot/528;
    svg.setAttribute('viewBox',`0 ${top} ${width} ${high}`);
    for(const node of svg.querySelectorAll('[x],[x1],[x2],[cx],[points],[width]')){
      if(node.classList.contains('chart-value'))continue;
      if(!node.chartGeometry)node.chartGeometry=Object.fromEntries(['x','x1','x2','cx','points','width'].filter(a=>node.hasAttribute(a)).map(a=>[a,node.getAttribute(a)]));
      for(const [key,value] of Object.entries(node.chartGeometry)){
        if(key==='points')node.setAttribute(key,value.split(' ').map(point=>{const [px,py]=point.split(',');return `${x(px)},${py}`;}).join(' '));
        else if(key==='width')node.setAttribute(key,String(Number(value)*plot/528));
        else node.setAttribute(key,Number(value)===0?'0':String(x(value)));
      }
    }
    // Time labels never overlap: the first and the last stay, a middle one shows only where it fits.
    const ticks=[...svg.querySelectorAll('text.chart-tick')];
    const box=t=>{let w=0;try{w=t.getComputedTextLength();}catch(e){}const at=Number(t.getAttribute('x')),a=t.getAttribute('text-anchor');return a==='start'?[at,at+w]:a==='end'?[at-w,at]:[at-w/2,at+w/2];};
    for(const t of ticks)t.removeAttribute('visibility');
    if(ticks.length>2){
      const lastBox=box(ticks.at(-1));let previous=box(ticks[0]);
      for(const t of ticks.slice(1,-1)){const b=box(t);if(b[0]<previous[1]+12||b[1]>lastBox[0]-12)t.setAttribute('visibility','hidden');else previous=b;}
    }
    if(ticks.length>1){const a=box(ticks[0]),b=box(ticks.at(-1));if(a[1]+8>b[0])ticks.at(-1).setAttribute('visibility','hidden');}
  }
}
new ResizeObserver(fitTrafficCharts).observe($('content'));
document.addEventListener('toggle',fitTrafficCharts,true);
async function load(){if(state.loading||!state.csrf)return;captureSharedDns();state.loading=true;$('refresh').disabled=true;try{const [users,status]=await Promise.all([api('/users'),api('/status')]);const results=await Promise.allSettled([api('/endpoint/control'),api('/endpoint/clients'),api('/audit'),api('/diagnostics'),api('/info'),status.capabilities.durable_quotas?api('/usage?'+new URLSearchParams({month:state.usageMonth})):Promise.resolve(null),api('/nodes'),api('/statistics?'+new URLSearchParams({period:state.statisticsPeriod,day:state.statisticsDay,node:state.statisticsNode})),api('/groups'),api('/updates'),api('/client-release').catch(()=>null)]);if(!state.csrf)return;state.users=users.users;state.status=status;[state.control,state.metrics,state.audit,state.diagnostics,state.info,state.usage,state.nodes,state.statistics,state.groups,state.updates,state.clientRelease]=results.map(r=>r.status==='fulfilled'?r.value:null);if(state.statisticsNode!=='main'&&state.nodes&&!state.nodes.nodes.some(n=>n.id===state.statisticsNode)){state.statisticsNode='main';state.statistics=await api('/statistics?'+new URLSearchParams({period:state.statisticsPeriod,day:state.statisticsDay,node:'main'}));}sampleLiveTraffic(state.metrics);state.usageHistory=await loadUsageHistory(state.usage);if(!state.csrf)return;state.loadedAt=new Date();const errors=results.map((r,i)=>r.status==='rejected'?['Управление endpoint','Метрики','Журнал','Работоспособность','Информация','Учёт расхода','Ноды','Статистика','Группы','Обновление панели'][i]:null).filter(Boolean);$('page-error').textContent=errors.length?`Не удалось обновить: ${errors.join(', ')}. Показатели этих блоков недоступны.`:'';$('page-error').hidden=!errors.length;refreshView();}catch(e){$('page-error').textContent=e.message;$('page-error').hidden=false;}finally{state.loading=false;$('refresh').disabled=false;}}
function openEditor(user=null){state.editing=user;state.creating=!user;$('user-limits').open=!!user;$('user-enabled-field').hidden=!user;$('user-group-field').hidden=!user&&(state.groups?.groups||[]).length<2;$('user-save').textContent=user?'Сохранить и применить':'Создать';$('delete-user').hidden=!user;$('delete-user').disabled=!state.status?.capabilities.remove_user;$('delete-user').title=state.status?.capabilities.remove_user?'':'Обновите endpoint для удаления пользователей.';$('editor-title').textContent=user?`Пользователь ${user.username}`:'Новый пользователь';const f=$('user-form');f.elements.username.value=user?.username||'';f.elements.username.disabled=!!user;const groupSelect=f.elements.group,groupList=state.groups?.groups||[];groupSelect.innerHTML=groupList.map(g=>`<option value="${escapeHTML(g.id)}">${escapeHTML(g.name)}</option>`).join('')||'<option value="">Нет доступных групп</option>';groupSelect.value=user?.group?.id||state.groups?.default_id||groupList[0]?.id||'';groupSelect.disabled=!groupList.length;f.elements.download.value=user?.policy.download_mbps??0;f.elements.upload.value=user?.policy.upload_mbps??0;f.elements.enabled.checked=user?.policy.enabled??true;f.elements.quota.value=(user?.policy.quota_bytes||0)/1073741824;f.elements.quota.disabled=!state.status?.capabilities.durable_quotas||hasNodes();$('quota-field').hidden=hasNodes()&&!(user?.policy.quota_bytes);$('quota-hint').textContent=f.elements.quota.disabled?'Текущий endpoint ещё не поддерживает месячную квоту.':'0 — без лимита. 1 ГиБ = 1 073 741 824 байта. Изменение лимита не обнуляет расход.';f.elements.expires.value=localDateTime(user?.policy.expires_at);f.elements.expires.disabled=!state.status?.capabilities.expiry;document.querySelectorAll('[data-expiry-days],#clear-expiry').forEach(b=>b.disabled=f.elements.expires.disabled);$('expiry-hint').textContent=f.elements.expires.disabled?'Текущий endpoint ещё не поддерживает срок доступа.':'Время в часовом поясе устройства. Пустое поле — без срока.';$('policy-note').textContent=user?'Расход за текущий месяц сохраняется при изменении политики.':'';$('editor-error').textContent='';$('editor').showModal();}
async function run(button,action,errorId='page-error'){if(state.busy)return;state.busy=true;button.disabled=true;$(errorId).textContent='';$(errorId).hidden=false;try{await action();}catch(e){$(errorId).textContent=e.message;}finally{state.busy=false;button.disabled=false;}}
function showLoginFactor(required) {
  $('login-credentials').hidden = required;
  $('login-factor').hidden = !required;
  const code = $('login-form').elements.code;
  code.required = required;
  if (required) code.focus();
  else code.value = '';
}

$('login-factor-back').addEventListener('click', () => {
  $('login-form').elements.password.value = '';
  $('login-error').textContent = '';
  showLoginFactor(false);
  $('login-form').elements.password.focus();
});

$('login-form').addEventListener('submit', event => {
  event.preventDefault();
  run(event.submitter, async () => {
    const form = event.target;
    const result = await api('/auth/login', {method:'POST',body:JSON.stringify({
      username:form.elements.username.value,password:form.elements.password.value,code:form.elements.code.value
    })});
    if (result.totp_required) {
      showLoginFactor(true);
      return;
    }
    form.elements.password.value = '';
    showLoginFactor(false);
    showWorkspace(result);
    await load();
  }, 'login-error');
});
$('user-form').addEventListener('submit',event=>{event.preventDefault();run(event.submitter,async()=>{const f=event.target,user=state.editing,groupID=f.elements.group.value,policy={...(user?.policy||{quota_bytes:0}),enabled:f.elements.enabled.checked,quota_bytes:quotaFromForm(f,user),download_mbps:Number(f.elements.download.value),upload_mbps:Number(f.elements.upload.value),expires_at:expiryFromForm(f,user)};const result=await api(user?'/users/'+user.id:'/users',{method:user?'PUT':'POST',body:JSON.stringify(user?{expected_revision:user.desired_revision,policy}:{username:f.elements.username.value,policy,group_id:groupID})});state.editing=result.user;f.elements.username.disabled=true;const moved=!!user&&groupID!==(user.group?.id||'');if(moved)await api('/users/'+result.user.id+'/group',{method:'PUT',body:JSON.stringify({group_id:groupID})});try{await api('/users/'+result.user.id+'/apply',{method:'POST'});}catch(e){await load();throw new Error('Настройки сохранены, но не применены. '+e.message);}$('editor').close();if(state.creating){state.creating=false;await load();const created=state.users.find(u=>u.id===result.user.id);if(created)openAccess(created,true);return;}notify(moved?'Доступ обновлён, пользователь переведён в другую группу.':'Доступ и скорости подтверждены endpoint.');await load();},'editor-error');});
// A bad value in the closed «Срок и ограничения» must be seen, not silently block the form.
$('user-form').addEventListener('invalid',event=>{if($('user-limits').contains(event.target))$('user-limits').open=true;},true);
$('create-user').addEventListener('click',()=>openEditor());$('refresh').addEventListener('click',()=>load());
document.addEventListener('click',event=>{if(event.target.closest('#group-add')){openGroupEditor();return;}const edit=event.target.closest('[data-group-edit]');if(edit){const group=state.groups?.groups.find(g=>g.id===edit.dataset.groupEdit);if(group)openGroupEditor(group);return;}const remove=event.target.closest('[data-group-delete]');if(!remove)return;const group=state.groups?.groups.find(g=>g.id===remove.dataset.groupDelete);if(!group)return;run(remove,async()=>{await api('/groups/'+group.id,{method:'DELETE'});notify(`Группа ${group.name} удалена.`);await load();});});
$('group-form').addEventListener('submit',event=>{event.preventDefault();run(event.submitter,async()=>{const f=event.target,group=state.editingGroup,locations=[...$('group-locations').querySelectorAll('input:checked')].map(input=>input.value);const result=await api(group?'/groups/'+group.id:'/groups',{method:group?'PUT':'POST',body:JSON.stringify({name:f.elements.name.value,locations})});$('group-editor').close();notify(group?`Группа ${result.group.name} сохранена.`:`Группа ${result.group.name} создана.`);await load();},'group-error');});
$('delete-group').addEventListener('click',()=>{const group=state.editingGroup;if(!group||state.busy)return;run($('delete-group'),async()=>{await api('/groups/'+group.id,{method:'DELETE'});$('group-editor').close();notify(`Группа ${group.name} удалена.`);await load();},'group-error');});
document.addEventListener('change',event=>{const box=event.target.closest('[data-select]');if(box){if(box.checked)state.selected.add(box.dataset.select);else state.selected.delete(box.dataset.select);box.closest('tr')?.classList.toggle('is-selected',box.checked);refreshBulkBar();return;}if(event.target.id!=='select-all')return;const boxes=[...$('user-list').querySelectorAll('[data-select]')],on=event.target.checked;boxes.forEach(b=>{b.checked=on;b.closest('tr')?.classList.toggle('is-selected',on);if(on)state.selected.add(b.dataset.select);else state.selected.delete(b.dataset.select);});refreshBulkBar();});
document.addEventListener('click',event=>{const toggle=event.target.closest('[data-menu]');if(toggle){const user=state.users.find(u=>u.id===toggle.dataset.menu);if(user){if(state.rowMenu===user.id){closeRowMenu();state.rowMenu=null;}else{openRowMenu(toggle,user);state.rowMenu=user.id;}}return;}if(event.target.closest('.row-menu')){setTimeout(()=>{closeRowMenu();state.rowMenu=null;},0);return;}closeRowMenu();state.rowMenu=null;});
document.addEventListener('click',event=>{const copy=event.target.closest('[data-menu-subscription]');if(!copy)return;run(copy,async()=>{const result=await api('/users/'+copy.dataset.menuSubscription+'/subscription',{method:'POST',body:JSON.stringify({rotate:false})});await navigator.clipboard.writeText(result.url);notify('Ссылка подписки скопирована в буфер обмена.');});});
document.addEventListener('click',event=>{const button=event.target.closest('[data-bulk]');if(!button||state.busy)return;const ids=[...state.selected];if(!ids.length)return;const kind=button.dataset.bulk;if(kind==='clear'){state.selected.clear();filterUsers();return;}if(kind==='move'){const group=$('bulk-group')?.value;if(!group)return;run(button,async()=>{await api('/users/groups',{method:'POST',body:JSON.stringify({user_ids:ids,group_id:group})});state.selected.clear();notify(`Переведено пользователей: ${ids.length}.`);await load();});return;}if(kind==='delete'){$('bulk-delete-description').textContent=`Будет удалено пользователей: ${ids.length}. Активные сессии завершатся, профили перестанут работать, восстановить доступ нельзя.`;$('bulk-delete-error').textContent='';$('bulk-delete-confirm').showModal();return;}const enable=kind==='unblock';run(button,async()=>{let failed=0;for(const id of ids){const user=state.users.find(u=>u.id===id);if(!user)continue;try{await api('/users/'+id,{method:'PUT',body:JSON.stringify({expected_revision:user.desired_revision,policy:{...user.policy,enabled:enable}})});await api('/users/'+id+'/apply',{method:'POST'});}catch{failed++;}}state.selected.clear();notify(failed?`Готово, но ${failed} из ${ids.length} не удалось: обновите список и повторите.`:`${enable?'Разблокировано':'Заблокировано'} пользователей: ${ids.length}.`);await load();});});
document.addEventListener('keydown',event=>{if(event.key!=='Escape'||!document.querySelector('.row-menu'))return;closeRowMenu();state.rowMenu=null;});
document.addEventListener('click',event=>{const open=event.target.closest('[data-node-groups]');if(!open)return;const node=state.nodes?.nodes.find(n=>n.id===open.dataset.nodeGroups);if(!node)return;state.nodeGroups=node.id;const groups=state.groups?.groups||[];$('node-groups-title').textContent=`Группы ноды ${node.name||node.domain}`;$('node-groups-domain').textContent=node.domain;$('node-groups-list').innerHTML=groups.length?groups.map(g=>{const all=!g.locations.length,attached=all||g.locations.includes(node.id);return `<label class="check"><input type="checkbox" value="${escapeHTML(g.id)}"${attached?' checked':''}${all?' disabled':''}>${escapeHTML(g.name)}${all?' <small class="muted">все локации</small>':''}</label>`;}).join(''):'<p class="hint">Групп пока нет: нода обслуживает всех, пока группы не заданы.</p>';$('node-groups-error').textContent='';$('node-groups').showModal();});
$('node-groups-form').addEventListener('submit',event=>{event.preventDefault();run(event.submitter,async()=>{const nodeID=state.nodeGroups,groups=state.groups?.groups||[];let changed=0;for(const input of $('node-groups-list').querySelectorAll('input:not([disabled])')){const group=groups.find(g=>g.id===input.value);if(!group)continue;const attached=group.locations.includes(nodeID);if(input.checked===attached)continue;const locations=input.checked?[...group.locations,nodeID]:group.locations.filter(id=>id!==nodeID);await api('/groups/'+group.id,{method:'PUT',body:JSON.stringify({locations})});changed++;}$('node-groups').close();notify(changed?`Группы ноды обновлены: ${changed}. Участники получат доступ при следующей синхронизации.`:'Изменений нет: нода уже привязана так же.');await load();},'node-groups-error');});
$('bulk-delete-form').addEventListener('submit',event=>{event.preventDefault();run(event.submitter,async()=>{const ids=[...state.selected];let failed=0;for(const id of ids){const user=state.users.find(u=>u.id===id);if(!user)continue;try{await api('/users/'+id,{method:'DELETE',body:JSON.stringify({expected_revision:user.desired_revision})});}catch{failed++;}}$('bulk-delete-confirm').close();state.selected.clear();notify(failed?`Удалено ${ids.length-failed} из ${ids.length}: остальные не подтвердили отзыв.`:`Удалено пользователей: ${ids.length}.`);await load();},'bulk-delete-error');});
$('delete-user').addEventListener('click',()=>{if(state.busy||!state.editing)return;state.deleting=state.editing;$('delete-description').textContent=`Пользователь ${state.deleting.username} будет удалён из панели и VPN-сервера.`;$('delete-error').textContent='';$('editor').close();$('delete-confirm').showModal();});
$('delete-form').addEventListener('submit',event=>{event.preventDefault();run(event.submitter,async()=>{const user=state.deleting;if(!user)return;await api('/users/'+user.id,{method:'DELETE',body:JSON.stringify({expected_revision:user.desired_revision})});$('delete-confirm').close();state.editing=null;notify(`Пользователь ${user.username} удалён. Доступ отозван на VPN-сервере.`);await load();},'delete-error');});
$('delete-confirm').addEventListener('close',()=>{state.deleting=null;});
function updateTransportHint(){$('transport-hint').textContent=$('profile-form').elements.protocol.value==='http3'?'HTTP/3 — QUIC через UDP/443. Попробуйте при потерях пакетов; если сеть блокирует UDP, выберите HTTP/2.':'HTTP/2 — начните с него: соединение через TCP/443, обычно совместимо с большим числом сетей.';}
$('profile-form').addEventListener('change',()=>{updateTransportHint();state.profileRequest++;state.profile=null;$('profile-result').hidden=true;$('profile-link').value='';setQR('profile-qr','');});
document.addEventListener('click',event=>{if(event.target.id==='usage-more')usagePage(event.target);if(event.target.id==='usage-all'){state.usageAll=!state.usageAll;refreshView();}});
// Перепроверка запрашивает только диагностику: остальные блоки обновятся по таймеру.
document.addEventListener('click',event=>{const button=event.target.closest('#diagnostics-recheck');if(!button)return;run(button,async()=>{state.diagnostics=await api('/diagnostics');refreshView();});});
document.addEventListener('submit',event=>{if(event.target.id!=='server-identity')return;event.preventDefault();const f=event.target.elements;run(event.submitter,async()=>{const saved=await api('/server',{method:'PUT',body:JSON.stringify({server_name:f.name.value.trim(),server_country:f.country.value.trim().toUpperCase()})});if(state.info){state.info.server_name=saved.server_name;state.info.server_country=saved.server_country;}render();notify(saved.server_name?`Название «${saved.server_name}» будет в новых профилях.`:'Название убрано: клиенты покажут домен.');},'identity-error');});
document.addEventListener('change',event=>{if(event.target.id==='usage-month'){if(state.busy){event.target.value=state.usage.month;return;}state.usageMonth=event.target.value;state.usageAll=false;load();}});
document.querySelectorAll('[data-expiry-days]').forEach(button=>button.addEventListener('click',()=>{const field=$('user-form').elements.expires;const current=field.value?new Date(field.value).getTime():0;field.value=localDateTime(new Date(Math.max(Date.now(),current)+Number(button.dataset.expiryDays)*86400000).toISOString());}));
$('clear-expiry').addEventListener('click',()=>$('user-form').elements.expires.value='');
async function loadFactorStatus() {
  const target = $('factor-settings');
  if (!target) return;
  try {
    const status = await api('/auth/2fa');
    if (!target.isConnected) return;
    target.innerHTML = status.enabled
      ? `<p class="ok">Включена</p><p class="hint">Осталось резервных кодов: ${number(status.recovery_remaining)}.</p>
         <div class="dialog-actions"><button type="button" data-factor="rotate">Обновить резервные коды</button><button type="button" data-factor="disable" class="danger">Отключить</button></div>`
      : '<p>После пароля потребуется код из приложения-аутентификатора.</p><div class="dialog-actions"><button type="button" data-factor="enable" class="primary">Настроить 2FA</button></div>';
  } catch (error) {
    if (target.isConnected) target.textContent = error.message;
  }
}

let factorAction;
document.addEventListener('click', event => {
  const button = event.target.closest('[data-factor]');
  if (!button) return;
  run(button, async () => {
    const action = button.dataset.factor;
    const setup = action === 'enable' ? await api('/auth/2fa/setup', {method:'POST'}) : null;
    if (state.view !== 'security' || !state.csrf) return;
    factorAction = action;
    $('factor-form').reset();
    $('factor-title').textContent = {enable:'Настройка 2FA',disable:'Отключение 2FA',rotate:'Новые резервные коды'}[action];
    $('factor-setup').hidden = !setup;
    $('factor-secret').value = setup?.secret || '';setQR('factor-qr',setup?.qr);
    $('factor-code-label').textContent = setup ? 'Код из приложения' : 'Код из приложения или резервный код';
    $('factor-error').textContent = '';
    $('factor-dialog').showModal();
  });
});

$('factor-form').addEventListener('submit', event => {
  event.preventDefault();
  run(event.submitter, async () => {
    const form = event.target;
    const result = await api('/auth/2fa', {method:'POST',body:JSON.stringify({
      action:factorAction,secret:$('factor-secret').value,password:form.elements.password.value,code:form.elements.code.value
    })});
    $('factor-dialog').close();
    if (result.recovery_codes?.length) {
      $('factor-codes').textContent = result.recovery_codes.join('\n');
      $('factor-recovery').showModal();
    }
    await loadFactorStatus();
  },'factor-error');
});
$('factor-dialog').addEventListener('close', () => {if (!$('factor-dialog').open) $('factor-form').reset();});
$('factor-recovery').addEventListener('close', () => {if (!$('factor-recovery').open) $('factor-codes').textContent = '';});

document.addEventListener('click',event=>{if(!event.target.closest('#change-password'))return;$('password-form').reset();$('password-error').textContent='';$('password-dialog').showModal();});
$('password-dialog').addEventListener('close',()=>$('password-form').reset());
$('password-form').addEventListener('submit',event=>{event.preventDefault();const form=event.target;run(event.submitter,async()=>{const f=form.elements;if(f.next.value!==f.confirm.value)throw new Error('Новые пароли не совпадают.');await api('/auth/password',{method:'POST',body:JSON.stringify({current_password:f.current.value,new_password:f.next.value})});$('password-dialog').close();await load();notify('Пароль администратора изменён. Остальные сессии панели завершены.');},'password-error');});
$('logout').addEventListener('click',event=>run(event.currentTarget,async()=>{await api('/auth/logout',{method:'POST'});showLogin();}));
document.addEventListener('click',event=>{const close=event.target.closest('[data-close]');if(close){$(close.dataset.close).close();return;}const button=event.target.closest('[data-action]');if(!button)return;const user=state.users.find(u=>u.id===button.dataset.id);if(!user)return;if(button.dataset.action==='edit'){openEditor(user);return;}if(button.dataset.action==='profile'){openAccess(user);return;}run(button,async()=>{if(button.dataset.action==='disconnect'){if(!confirm(`Завершить транспортные соединения пользователя ${user.username}? Он сможет подключиться снова.`))return;const result=await api('/users/'+user.id+'/disconnect',{method:'POST'});notify(`Запрошено отключение транспортных соединений: ${result.disconnect_requested}.`);}else if(button.dataset.action==='apply'){await api('/users/'+user.id+'/apply',{method:'POST'});notify('Политика подтверждена endpoint.');}await load();});});
$('profile-form').addEventListener('submit',event=>{event.preventDefault();run(event.submitter,async()=>{state.profile=null;$('profile-result').hidden=true;$('profile-link').value='';setQR('profile-qr','');const f=event.target;const request=++state.profileRequest;const profile=await api('/users/'+state.profileUser.id+'/profile',{method:'POST',body:JSON.stringify({protocol:f.elements.protocol.value,anti_dpi:f.elements.anti_dpi.checked})});if(!$('profile').open||request!==state.profileRequest)return;state.profile=profile;$('profile-link').value=state.profile.deep_link;setQR('profile-qr',state.profile.qr);$('profile-result').hidden=false;},'profile-error');});
$('copy-profile').addEventListener('click',event=>run(event.currentTarget,async()=>{if(!state.profile)return;await navigator.clipboard.writeText(state.profile.deep_link);$('profile-error').textContent='Ссылка скопирована.';},'profile-error'));
$('download-profile').addEventListener('click',()=>{if(!state.profile)return;const url=URL.createObjectURL(new Blob([state.profile.toml],{type:'application/toml'}));const link=document.createElement('a');link.href=url;link.download=state.profile.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
$('profile').addEventListener('close',()=>{state.profileRequest++;state.profile=null;state.profileUser=null;$('profile-link').value='';setQR('profile-qr','');$('profile-result').hidden=true;});
document.addEventListener('input',event=>{if(event.target.id==='search')filterUsers();});document.addEventListener('change',event=>{if(event.target.id==='user-sort'){
  userSort=event.target.value;
  try { localStorage.setItem('netlane.userSort',userSort); } catch {}
  filterUsers();
} else if(event.target.id==='user-filter'||event.target.id==='user-group'){
  if(event.target.id==='user-filter' && onlineUserRoute() && event.target.value!=='online')history.replaceState(null,'','#users');
  filterUsers();
}});
document.addEventListener('change',event=>{if(event.target.id==='audit-action'){state.auditFilterAction=event.target.value;render();}if(event.target.id==='audit-user'){state.auditFilterUser=event.target.value;render();}});
window.addEventListener('hashchange',event=>{
  if(new URL(event.oldURL).hash.startsWith('#users/online') && location.hash==='#users' && $('user-filter'))$('user-filter').value='all';
  captureSharedDns();notify('');render();});
setInterval(() => {
  if (!state.csrf || document.hidden || state.busy) return;
  if (nodeDialog.open) {
    if (!nodeDetails.request) loadNodeDetails();
    return;
  }
  if (!document.querySelector('dialog[open]') && state.view !== 'routing') load();
}, 15000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.csrf && !state.busy && !document.querySelector('dialog[open]') && state.view !== 'routing') load();
});
(async()=>{try{showWorkspace(await api('/auth/session'));await load();}catch{showLogin();}})();

// The user's subscription link, ready to send; the profile for a single server is folded below it.
function openAccess(user,created=false){
  state.profileUser=user;state.profile=null;
  $('profile-title').textContent=created?'Пользователь создан':'Доступ пользователя';
  $('profile-user').textContent=user.username;$('profile-server').textContent=state.status.domain;
  $('profile-result').hidden=true;$('profile-link').value='';setQR('profile-qr','');$('profile-error').textContent='';
  $('profile-form').reset();updateTransportHint();$('single-profile').open=false;
  for(const help of $('profile-form').querySelectorAll('details'))help.open=false;
  $('profile').showModal();
  loadSubscription(user);
}
function subscriptionNote(text){$('subscription-note').textContent=text;$('subscription-note').hidden=!text;}
function showSubscription(result){
  subscriptionNote('');
  $('subscription-url').value=result.url;setQR('subscription-qr',result.qr);
  $('subscription-wait').hidden=true;$('subscription-result').hidden=false;
}
async function loadSubscription(user){
  $('subscription-url').value='';setQR('subscription-qr','');$('subscription-result').hidden=true;$('subscription-wait').hidden=false;$('subscription-error').textContent='';subscriptionNote('');
  try{
    const result=await api('/users/'+user.id+'/subscription',{method:'POST',body:JSON.stringify({rotate:false})});
    if(state.profileUser!==user)return;
    showSubscription(result);$('subscription-copy').focus();
  }catch(error){if(state.profileUser===user){$('subscription-wait').hidden=true;$('subscription-error').textContent=error.message;}}
}
$('subscription-rotate').addEventListener('click',event=>{
  const user=state.profileUser;
  if(!user||!confirm(`Сменить доступ ${user.username}? Старые ссылка и пароль VPN перестанут работать, текущие соединения оборвутся. Пользователю нужно будет вставить в приложение новую ссылку.`))return;
  run(event.currentTarget,async()=>{
    const result=await api('/users/'+user.id+'/subscription',{method:'POST',body:JSON.stringify({rotate:true})});
    if(state.profileUser===user)showSubscription(result);
    await load();
    const away=result.offline_nodes||[];
    const text='Доступ сменён. Отправьте пользователю новую ссылку.'+(away.length?` Ноды без связи: ${away.join(', ')}. Там старый пароль отключится, когда нода вернётся.`:'');
    if(state.profileUser===user)subscriptionNote(text);else notify(text);
  },'subscription-error');
});
$('subscription-copy').addEventListener('click',event=>run(event.currentTarget,async()=>{await navigator.clipboard.writeText($('subscription-url').value);subscriptionNote('Ссылка скопирована.');},'subscription-error'));
$('profile').addEventListener('close',()=>{if($('profile').open)return;state.profileUser=null;$('subscription-url').value='';setQR('subscription-qr','');$('subscription-result').hidden=true;});
document.addEventListener('click',event=>{if(event.target.id==='node-add'){run(event.target,async()=>{const result=await api('/nodes/invite',{method:'POST',body:'{}'});$('node-command').value=result.command;$('node-rejoin').value=result.rejoin_command;$('node-expires').textContent='Код действует до '+new Date(result.expires_at).toLocaleString('ru-RU')+' и подходит для одной ноды.';$('node-invite-error').textContent='';$('node-invite').showModal();});return;}const del=event.target.closest('[data-node-delete]');if(del){const node=state.nodes?.nodes.find(n=>n.id===del.dataset.nodeDelete);if(!node)return;state.deletingNode=node;$('node-delete-description').textContent=`Нода ${(node.name||node.domain)} (${node.domain}) будет отключена от этого сервера.`;$('node-delete-error').textContent='';$('node-delete').showModal();}});
const nodeDetails = {id:null, tab:'status', data:null, error:'', request:null};
const nodeDialog = $('node-details');

function nodeDate(value) {
  return value ? new Date(value).toLocaleString('ru-RU') : '—';
}

function nodeUserStatus(user) {
  if (user.expected_revision !== user.applied_revision) return ['Ожидает применения','warn'];
  if (user.expected_revision === null) return ['Доступ отсутствует','muted'];
  if (!user.enabled) return ['Отключён','muted'];
  if (user.expires_at && Date.parse(user.expires_at) <= Date.now()) return ['Срок истёк','muted'];
  return ['Доступ разрешён','ok'];
}

function nodeDetailTable(headers, rows, empty) {
  return `<div class="table-wrap"><table><thead><tr>${headers}</tr></thead><tbody>${rows || `<tr><td colspan="3" class="empty">${empty}</td></tr>`}</tbody></table></div>`;
}

function renderNodeDetails() {
  for (const button of nodeDialog.querySelectorAll('[data-node-tab]')) {
    button.setAttribute('aria-pressed', String(button.dataset.nodeTab === nodeDetails.tab));
  }
  const body = $('node-detail-body');
  const details = nodeDetails.data;
  if (!details) {
    body.innerHTML = nodeDetails.error
      ? `<p class="error" role="alert">${escapeHTML(nodeDetails.error)}</p>`
      : '<p class="muted">Загрузка данных…</p>';
    return;
  }
  const {node, users, users_revision: revision, month} = details;
  if (nodeDetails.tab === 'users') {
    const rows = users.filter(u => u.expected_revision !== null || u.applied_revision !== null).map(u => {
      const [label, color] = nodeUserStatus(u);
      return `<tr><td>${escapeHTML(u.username)}</td><td class="${color}">${label}</td><td class="num">${u.applied_revision ?? '—'} / ${u.expected_revision ?? '—'}</td></tr>`;
    }).join('');
    body.innerHTML = '<p class="hint">Ревизии последнего отчёта ноды и настроек, применённых на главном сервере.</p>' +
      nodeDetailTable('<th>Пользователь</th><th>Доступ</th><th class="num">Нода / главный</th>', rows, 'Главный сервер ещё не передал пользователей.');
  } else if (nodeDetails.tab === 'traffic') {
    const active = users.filter(u => u.download_bytes || u.upload_bytes);
    const down = active.reduce((total,u) => total + u.download_bytes, 0);
    const up = active.reduce((total,u) => total + u.upload_bytes, 0);
    const rows = active.map(u => `<tr><td>${escapeHTML(u.username)}</td><td class="num">${bytes(u.download_bytes)}</td><td class="num">${bytes(u.upload_bytes)}</td></tr>`).join('');
    body.innerHTML = `<p class="hint">Последний отчёт ноды за ${escapeHTML(month)} (UTC).</p>
      <dl class="node-detail-facts"><dt>Загрузка</dt><dd>${bytes(down)}</dd><dt>Отдача</dt><dd>${bytes(up)}</dd></dl>` +
      nodeDetailTable('<th>Пользователь</th><th class="num">Загрузка</th><th class="num">Отдача</th>', rows, 'Нода пока не сообщила о расходе за этот месяц.');
  } else {
    const sync = !node.online ? 'Нет свежего отчёта' :
      node.applied_revision === revision ? 'Синхронизирована' : 'Ожидает синхронизации';
    body.innerHTML = `<dl class="node-detail-facts">
      <dt>Связь с главным сервером</dt><dd class="${node.online ? 'ok' : 'warn'}">${node.online ? 'На связи' : 'Нет связи'}</dd>
      <dt>Синхронизация</dt><dd>${sync}</dd>
      <dt>Последний контакт</dt><dd>${escapeHTML(nodeDate(node.last_seen_at))}</dd>
      <dt>Нода добавлена</dt><dd>${escapeHTML(nodeDate(node.created_at))}</dd>
      <dt>Ревизия ноды / главного сервера</dt><dd>${node.applied_revision} / ${revision}</dd>
      <dt>Версия Netlane</dt><dd>${nodeRelease(node)}</dd>
      <dt>Версия движка</dt><dd>${escapeHTML(node.endpoint_version || '—')}</dd>
    </dl>`;
  }
}

async function loadNodeDetails() {
  nodeDetails.request?.abort();
  const request = new AbortController();
  nodeDetails.request = request;
  nodeDetails.error = '';
  $('node-detail-refresh').disabled = true;
  renderNodeDetails();
  try {
    const data = await api('/nodes/' + encodeURIComponent(nodeDetails.id), {signal:request.signal});
    if (!request.signal.aborted) nodeDetails.data = data;
  } catch (error) {
    if (!request.signal.aborted) {
      nodeDetails.data = null;
      nodeDetails.error = error.message;
    }
  } finally {
    if (nodeDetails.request === request) nodeDetails.request = null;
    if (!request.signal.aborted) {
      $('node-detail-refresh').disabled = false;
      renderNodeDetails();
    }
  }
}

document.addEventListener('click', event => {
  const open = event.target.closest('[data-node-detail]');
  if (!open) return;
  const node = state.nodes?.nodes.find(n => n.id === open.dataset.nodeDetail);
  if (!node) return;
  nodeDetails.id = node.id;
  nodeDetails.data = null;
  nodeDetails.tab = 'status';
  $('node-details-title').textContent = node.name || node.domain;
  $('node-details-domain').textContent = node.domain;
  nodeDialog.showModal();
  loadNodeDetails();
});
nodeDialog.addEventListener('click', event => {
  const tab = event.target.closest('[data-node-tab]');
  if (!tab) return;
  nodeDetails.tab = tab.dataset.nodeTab;
  renderNodeDetails();
});
nodeDialog.addEventListener('close', () => {
  if (nodeDialog.open) return;
  nodeDetails.request?.abort();
  if (state.csrf && state.view === 'nodes') load();
});
$('node-detail-refresh').addEventListener('click', loadNodeDetails);

$('node-copy').addEventListener('click',event=>run(event.currentTarget,async()=>{await navigator.clipboard.writeText($('node-command').value);$('node-invite-error').textContent='Команда скопирована.';},'node-invite-error'));
$('node-rejoin-copy').addEventListener('click',event=>run(event.currentTarget,async()=>{await navigator.clipboard.writeText($('node-rejoin').value);$('node-invite-error').textContent='Команда повторного подключения скопирована.';},'node-invite-error'));
$('node-invite').addEventListener('close',()=>{$('node-command').value='';$('node-rejoin').value='';load();});
$('node-delete-form').addEventListener('submit',event=>{event.preventDefault();run(event.submitter,async()=>{const node=state.deletingNode;if(!node)return;await api('/nodes/'+node.id,{method:'DELETE'});$('node-delete').close();notify(`Нода ${node.name||node.domain} удалена.`);await load();},'node-delete-error');});


let sharedSettings = null;
let sharedRuleId = null;
let sharedDirty = false;
let sharedLoading = false;

function sharedRulesPage() {
  return `<section class="panel"><div class="panel-head"><h2>Правила и DNS подписки</h2></div>
    <p>Эти настройки получают все пользователи подписки. Приложение забирает их при запуске и по расписанию подписки; вручную — щелчком по строке аккаунта внизу навигации или кнопкой «Обновить» на странице «Серверы».</p>
    <p class="hint">Пользователь выбирает набор на странице «Подключение» или «Правила». Личные наборы сохраняются. Изменения применяются при следующем подключении.</p>
    <div id="shared-settings-body" aria-live="polite"></div>
    <p id="shared-settings-error" class="error" role="alert"></p>
  </section>`;
}

async function loadSharedSettings() {
  if (sharedLoading) return;
  sharedLoading = true;
  try {
    if (!sharedSettings) sharedSettings = await api('/client-settings');
    if (state.view === 'routing') renderSharedSettings();
  } catch (error) {
    if ($('shared-settings-error')) $('shared-settings-error').textContent = error.message;
  } finally { sharedLoading = false; }
}

function renderSharedSettings() {
  const target = $('shared-settings-body');
  if (!target || !sharedSettings) return;
  const inherited = sharedSettings.dns_servers === null;
  target.innerHTML = `<div class="shared-rules-toolbar"><h3>Наборы правил</h3>
      <button type="button" id="shared-add-rule">Добавить набор</button></div>
    <div class="table-wrap"><table><thead><tr><th>Название</th><th>Маршрут адресов</th><th>Адресов / приложений</th><th>Действия</th></tr></thead>
    <tbody>${sharedSettings.rule_sets.map(set => `<tr><td>${escapeHTML(set.name)}</td>
      <td>${set.routing.Mode==='selective'?'Через VPN':'Напрямую'}</td>
      <td>${set.routing.Destinations.length} / ${set.routing.Applications.length}</td>
      <td><div class="actions"><button type="button" data-shared-edit="${escapeHTML(set.id)}">Изменить</button><button type="button" data-shared-delete="${escapeHTML(set.id)}" class="danger">Удалить</button></div></td></tr>`).join('') || '<tr><td colspan="4" class="empty">Наборы ещё не созданы.</td></tr>'}</tbody></table></div>
    <label class="check shared-dns"><input type="checkbox" id="shared-dns-override" ${inherited?'':'checked'}>Задавать DNS для серверов подписки</label>
    <label>DNS-серверы<textarea id="shared-dns" rows="4" ${inherited?'disabled':''} placeholder="1.1.1.1&#10;tls://1.1.1.1&#10;https://dns.example.com/dns-query">${escapeHTML((sharedSettings.dns_servers || []).join('\n'))}</textarea></label>
    <p class="hint">До 8 адресов, по одному на строку. Пустой список при включённой настройке — DNS движка по умолчанию. При выключенной настройке используются личные DNS пользователя.</p>
    <label class="shared-bypass">Сети мимо Netlane<textarea id="shared-bypass" rows="4" placeholder="198.51.100.0/24&#10;203.0.113.5">${escapeHTML((sharedSettings.bypass_networks || []).join('\n'))}</textarea></label>
    <p class="hint">IPv4-адреса и подсети от /8, по одному на строку, до 64. Клиенты не берут их в туннель: они остаются офису, другому VPN или домашней сети. Частные сети (10/8, 172.16/12, 192.168/16) и 100.64/10 исключены всегда.</p>
    <div class="shared-rules-toolbar shared-routes-head"><h3>Маршруты по серверам</h3><button type="button" id="shared-add-route">Добавить маршрут</button></div>
    <p class="hint">Сайты и программы маршрута идут через выбранный сервер, к какому бы серверу ни подключился пользователь: приложение держит к нему второй туннель. Пользователь получает только маршруты на серверы своей группы. Если сервер маршрута недоступен, его сайты не откроются.</p>
    <div id="shared-routes">${(sharedSettings.server_routes || []).map(routeCard).join('') || '<p class="empty">Маршрутов нет: весь трафик идёт через сервер, к которому подключён пользователь.</p>'}</div>
    <div class="dialog-actions"><span id="shared-dirty" class="muted">${sharedDirty?'Есть несохранённые изменения':'Ревизия '+sharedSettings.revision}</span><button type="button" id="shared-reload">Загрузить сохранённое</button><button type="button" class="primary" id="shared-save">Сохранить для подписок</button></div>`;
}

// Servers a route can name: the main server and every node, by the ids subscriptions use.
function routeServers() {
  return [{id:'main',name:state.info?.server_name||state.status?.domain||'Главный сервер',country:state.info?.server_country},
    ...(state.nodes?.nodes||[]).map(n=>({id:n.id,name:n.name||n.domain,country:n.country}))];
}

function routeCard(route, index) {
  const servers = routeServers();
  const known = servers.some(server=>server.id===route.server);
  const options = servers.map(server=>`<option value="${escapeHTML(server.id)}" ${server.id===route.server?'selected':''}>${escapeHTML(server.name)}${server.id==='main'?' · главный':''}</option>`).join('')
    + (known ? '' : `<option value="${escapeHTML(route.server)}" selected>Сервер удалён (${escapeHTML(route.server)})</option>`);
  return `<div class="route-card" data-route="${index}">
    <div class="route-card-head"><label>Сервер<select data-route-server aria-label="Сервер маршрута ${index+1}">${options}</select></label>
      <button type="button" class="danger" data-route-delete="${index}">Удалить</button></div>
    <div class="route-card-lists"><label>Сайты и IP<textarea data-route-dest rows="4" placeholder="example.com&#10;*.example.org&#10;203.0.113.0/24">${escapeHTML((route.destinations||[]).join('\n'))}</textarea></label>
      <label>Программы Windows<textarea data-route-apps rows="4" placeholder="telegram.exe&#10;Google Chrome.exe">${escapeHTML((route.applications||[]).join('\n'))}</textarea></label>
      <label>Программы macOS<textarea data-route-mac-apps rows="4" placeholder="Telegram&#10;Google Chrome" title="Имя процесса, как в Мониторинге системы">${escapeHTML((route.macos_applications||[]).join('\n'))}</textarea></label></div>
  </div>`;
}

function captureSharedDns() {
  if (!sharedSettings || !$('shared-dns')) return;
  sharedSettings.dns_servers = $('shared-dns-override').checked
    ? $('shared-dns').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean) : null;
  sharedSettings.bypass_networks = $('shared-bypass').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const lines = text => text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  sharedSettings.server_routes = [...document.querySelectorAll('#shared-routes .route-card')].map(card=>({
    server: card.querySelector('[data-route-server]').value,
    destinations: lines(card.querySelector('[data-route-dest]').value),
    applications: lines(card.querySelector('[data-route-apps]').value),
    macos_applications: lines(card.querySelector('[data-route-mac-apps]').value),
  }));
}

function markSharedDirty() {
  sharedDirty = true;
  if ($('shared-dirty')) $('shared-dirty').textContent = 'Есть несохранённые изменения';
}

function editSharedRule(id = null) {
  captureSharedDns();
  const rule = sharedSettings?.rule_sets.find(set=>set.id===id);
  sharedRuleId = id;
  const form = $('shared-rule-form');
  form.elements.name.value = rule?.name || '';
  form.elements.mode.value = rule?.routing.Mode || 'selective';
  form.elements.destinations.value = (rule?.routing.Destinations || []).join('\n');
  form.elements.applications.value = (rule?.routing.Applications || []).map(app=>app.Action+' '+app.Name).join('\n');
  $('shared-rule-error').textContent = '';
  $('shared-rule-editor').showModal();
}

document.addEventListener('input', event => {
  if (event.target.id === 'shared-dns' || event.target.id === 'shared-bypass' || event.target.closest?.('#shared-routes')) markSharedDirty();
});
document.addEventListener('change', event => {
  if (event.target.matches?.('[data-route-server]')) { markSharedDirty(); return; }
  if (event.target.id !== 'shared-dns-override') return;
  $('shared-dns').disabled = !event.target.checked;
  markSharedDirty();
});
document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.id==='shared-add-rule') {
    if (sharedSettings.rule_sets.length>=10) { $('shared-settings-error').textContent='Можно создать до 10 наборов.'; return; }
    editSharedRule();
  }
  if (button.dataset.sharedEdit) editSharedRule(button.dataset.sharedEdit);
  if (button.id==='shared-add-route') {
    captureSharedDns();
    const routes = sharedSettings.server_routes || (sharedSettings.server_routes = []);
    if (routes.length>=10) { $('shared-settings-error').textContent='Можно задать до 10 маршрутов.'; return; }
    const free = routeServers().find(server=>!routes.some(route=>route.server===server.id));
    if (!free) { $('shared-settings-error').textContent='Для каждого сервера уже есть маршрут.'; return; }
    routes.push({server:free.id,destinations:[],applications:[],macos_applications:[]});
    markSharedDirty();renderSharedSettings();
    document.querySelector('#shared-routes .route-card:last-child [data-route-dest]')?.focus();
  }
  if (button.dataset.routeDelete !== undefined) {
    captureSharedDns();
    sharedSettings.server_routes.splice(Number(button.dataset.routeDelete),1);
    markSharedDirty();renderSharedSettings();
  }
  if (button.dataset.sharedDelete) {
    if (!confirm('Удалить набор из подписок? В клиентах он исчезнет после обновления подписки.')) return;
    captureSharedDns();
    sharedSettings.rule_sets = sharedSettings.rule_sets.filter(set=>set.id!==button.dataset.sharedDelete);
    markSharedDirty();renderSharedSettings();
  }
  if (button.id==='shared-reload') {
    if (sharedDirty && !confirm('Загрузить настройки с сервера и отменить несохранённые правки?')) return;
    sharedSettings=null;sharedDirty=false;loadSharedSettings();
  }
  if (button.id==='shared-save') run(button,async()=>{
    captureSharedDns();
    const saved=await api('/client-settings',{method:'PUT',body:JSON.stringify(sharedSettings)});
    sharedSettings=saved;sharedDirty=false;renderSharedSettings();notify('Правила, DNS, сети мимо Netlane и маршруты по серверам опубликованы в подписках.');
  },'shared-settings-error');
});
$('shared-rule-form').addEventListener('submit',event=>{
  event.preventDefault();
  const form=event.target;
  const apps=form.elements.applications.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const applications=[];
  for(const line of apps) {
    const match=/^(vpn|direct)\s+(.+\.exe)$/i.exec(line);
    if(!match){$('shared-rule-error').textContent='Укажите маршрут vpn или direct и имя процесса .exe.';return;}
    applications.push({Action:match[1].toLowerCase(),Name:match[2]});
  }
  const set={id:sharedRuleId || crypto.randomUUID().replaceAll('-',''),name:form.elements.name.value.trim(),routing:{
    Mode:form.elements.mode.value,Destinations:form.elements.destinations.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean),Applications:applications
  }};
  const index=sharedSettings.rule_sets.findIndex(s=>s.id===set.id);
  if(index<0)sharedSettings.rule_sets.push(set);else sharedSettings.rule_sets[index]=set;
  markSharedDirty();renderSharedSettings();$('shared-rule-editor').close();
});

document.addEventListener('click',event=>{const button=event.target.closest('[data-statistics-period]');if(!button||state.loading||state.busy)return;state.statisticsPeriod=button.dataset.statisticsPeriod;load();});
document.addEventListener('change',event=>{if(event.target.id!=='statistics-day'||state.loading||state.busy)return;state.statisticsDay=event.target.value;load();});

function locationPanel(open,focus){const picker=$('statistics-location-picker'),panel=$('statistics-location-panel'),button=$('statistics-location-button');if(!picker||!panel||!button)return;panel.hidden=!open;button.setAttribute('aria-expanded',String(open));picker.classList.toggle('is-open',open);if(!open){if(focus)button.focus();return;}const selected=[...panel.querySelectorAll('.location-row')].find(r=>r.getAttribute('aria-selected')==='true');(focus&&selected?selected:button).focus();}
document.addEventListener('click',event=>{if(event.target.closest('#statistics-location-button')){locationPanel($('statistics-location-panel').hidden);return;}const row=event.target.closest('[data-statistics-location]');if(row){if(state.loading||state.busy)return;locationPanel(false);if(row.dataset.statisticsLocation!==state.statisticsNode){state.statisticsNode=row.dataset.statisticsLocation;state.statistics=null;load();}return;}if(!event.target.closest('#statistics-location-picker'))locationPanel(false);});
document.addEventListener('keydown',event=>{const panel=$('statistics-location-panel');if(!panel||panel.hidden)return;if(event.key==='Escape'){event.preventDefault();locationPanel(false,true);return;}if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;event.preventDefault();const rows=[...panel.querySelectorAll('.location-row')];if(!rows.length)return;const index=rows.indexOf(document.activeElement),step=event.key==='ArrowDown'?1:-1;rows[index<0?(step>0?0:rows.length-1):Math.min(Math.max(index+step,0),rows.length-1)].focus();});
// Запрос обновления: страница показывает этап и процент, а когда панель вернётся новой
// версией — перезагружается.
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-update-apply]');
  if(!button||state.busy||state.updating)return;
  const version=button.dataset.updateApply;
  if(!confirm(`Обновить панель до ${version}? Службы перезапустятся, VPN-соединения прервутся на несколько секунд.`))return;
  state.updating=true;render();
  (async()=>{
    try{await api('/updates/apply',{method:'POST'});}
    catch(error){
      // Панель перезапускается раньше ответа: это не ошибка, обновление уже идёт.
      if(!/соединени/i.test(error.message)){state.updating=false;render();$('page-error').textContent=error.message;$('page-error').hidden=false;return;}
    }
    const from=state.updates?.current;
    for(let i=0;i<300;i++){
      await new Promise(done=>setTimeout(done,2000));
      try{
        const next=await api('/updates');
        state.updates=next;updateOffline=false;
        if(state.view==='server')$('content').innerHTML=serverView();
        paintVersion();
        if(next&&next.current&&next.current!==from){location.reload();return;}
        if(next&&next.progress&&next.progress.stage==='failed'){state.updating=false;render();notify('Обновление не удалось: причина на карточке обновления.');return;}
        if(next&&next.progress&&next.progress.stage==='done'){state.updating=false;render();return;}
      }
      catch(error){
        if(/Сессия/i.test(error.message)){location.reload();return;}
        updateOffline=true;if(state.view==='server')$('content').innerHTML=serverView();paintVersion();
      }
    }
    state.updating=false;render();
    notify('Обновление идёт дольше обычного. Журнал: journalctl -u trusttunnel-admin -n 50');
  })();
});
const chartTip=(()=>{let node=null;const colors=['var(--accent)','#56c6a6'];return{show(hit,x,y){if(!node){node=document.createElement('div');node.className='chart-tip';node.hidden=true;document.body.appendChild(node);}const parts=String(hit.dataset.tip||'').split('|');node.textContent='';const head=document.createElement('div');head.className='chart-tip-time';head.textContent=parts[0]||'';node.appendChild(head);parts.slice(1).forEach((part,index)=>{const[title,value,color]=part.split('~');const row=document.createElement('div');row.className='chart-tip-row';const swatch=document.createElement('span');swatch.className='chart-tip-swatch';swatch.style.background=color||colors[index%colors.length];const label=document.createElement('span');label.textContent=title||'';const amount=document.createElement('span');amount.textContent=value||'';row.append(swatch,label,amount);node.appendChild(row);});node.hidden=false;const width=node.offsetWidth,height=node.offsetHeight;node.style.left=Math.max(8,Math.min(x+16,innerWidth-width-8))+'px';node.style.top=Math.max(8,Math.min(y-height/2,innerHeight-height-8))+'px';},hide(){if(node)node.hidden=true;}};})();
document.addEventListener('mousemove',event=>{const svg=event.target instanceof Element?event.target.closest('svg'):null;const hits=svg?svg.querySelectorAll('.chart-hit'):null;if(!hits||!hits.length){chartTip.hide();return;}const box=svg.getBoundingClientRect(),view=svg.viewBox.baseVal,pointer=view.x+(event.clientX-box.left)/box.width*(view.width||620);let hit=null,best=Infinity;for(const candidate of hits){const centre=Number(candidate.getAttribute('x'))+Number(candidate.getAttribute('width'))/2,distance=Math.abs(centre-pointer);if(distance<best){best=distance;hit=candidate;}}const place=(chart,candidate)=>{const cursor=chart.querySelector('.chart-cursor');if(!cursor||!candidate)return;const centre=Number(candidate.getAttribute('x'))+Number(candidate.getAttribute('width'))/2;cursor.setAttribute('x1',centre);cursor.setAttribute('x2',centre);cursor.style.display='';};place(svg,hit);
  // Графики «Обзора» делят одну шкалу времени: курсор встаёт на тот же момент во всех, подсказка собирает их значения.
  const grid=svg.closest('.statistics-grid');if(grid&&hit.dataset.at){const at=Number(hit.dataset.at);const rows=[];let head='';for(const chart of grid.querySelectorAll('svg')){let near=null,gap=Infinity;for(const candidate of chart.querySelectorAll('.chart-hit[data-at]')){const d=Math.abs(Number(candidate.dataset.at)-at);if(d<gap){gap=d;near=candidate;}}if(!near)continue;place(chart,near);const parts=String(near.dataset.tip||'').split('|');if(chart===svg)head=parts[0];rows.push(...parts.slice(1));}chartTip.show({dataset:{tip:[head,...rows].join('|')}},event.clientX,event.clientY);return;}
  chartTip.show(hit,event.clientX,event.clientY);});
document.addEventListener('mouseout',event=>{const svg=event.target instanceof Element?event.target.closest('svg'):null;if(!svg||(event.relatedTarget&&svg.contains(event.relatedTarget)))return;const charts=svg.closest('.statistics-grid')?svg.closest('.statistics-grid').querySelectorAll('svg'):[svg];for(const chart of charts){const cursor=chart.querySelector('.chart-cursor');if(cursor)cursor.style.display='none';}});// Older audit pages stay until the page is reloaded; the regular refresh only replaces the newest page.
document.addEventListener('click',event=>{const button=event.target.closest('#audit-more');if(!button)return;run(button,async()=>{const events=auditEvents();const page=await api('/audit?'+new URLSearchParams({before:events[events.length-1].id}));state.auditOlder=(state.auditOlder||[]).concat(page.events);state.auditOlderMore=page.more;render();});});
// Node name and country: what clients show for the location.
document.addEventListener('click',event=>{const open=event.target.closest('[data-node-edit]');if(!open)return;const node=state.nodes?.nodes.find(n=>n.id===open.dataset.nodeEdit);if(!node)return;state.nodeEdit=node.id;const f=$('node-edit-form').elements;f.name.value=node.name||'';f.country.value=node.country||'';$('node-edit-domain').textContent=node.domain||'';$('node-edit-error').textContent='';$('node-edit').showModal();f.name.focus();});
$('node-edit-form').addEventListener('submit',event=>{event.preventDefault();const f=event.target.elements;run(event.submitter,async()=>{const saved=await api('/nodes/'+encodeURIComponent(state.nodeEdit),{method:'PUT',body:JSON.stringify({name:f.name.value.trim(),country:f.country.value.trim().toUpperCase()})});const list=state.nodes?.nodes||[];const i=list.findIndex(n=>n.id===saved.node.id);if(i>=0)list[i]=Object.assign({},list[i],saved.node);$('node-edit').close();render();notify(`Нода «${saved.node.name||saved.node.domain}» сохранена.`);},'node-edit-error');});

// The website strangers see: one page for main and for each node.
const site = {location:'', saved:'', timer:0, turn:0};
const siteStates = {
  applied: ['Страница показывается на сервере.', 'ok'],
  waiting: ['Нода ещё не получила изменение. Она заберёт его, как только выйдет на связь.', 'warn'],
  unsupported: ['Нода не умеет менять страницу: обновите на ней Netlane до 0.9.1. Сохранённая страница применится после обновления.', 'warn'],
};
function siteStatus(view) {
  const [text, tone] = siteStates[view.state];
  $('site-state').className = tone;
  $('site-state').textContent = view.html || view.state !== 'applied' ? text : 'Сейчас показывается стандартная страница.';
  $('site-reset').hidden = !view.html;
}
function showSitePreview(url) {
  const old = $('site-preview');
  // A new frame: changing src would add an entry to the browser history.
  const frame = old.cloneNode();
  if (url) frame.src = url; else frame.removeAttribute('src');
  old.replaceWith(frame);
}
async function previewSite() {
  clearTimeout(site.timer);
  const turn = ++site.turn;
  const html = $('site-form').elements.html.value;
  $('site-error').textContent = '';
  if (!html.trim()) { showSitePreview(''); return; }
  try {
    const {id} = await api('/site-preview', {method:'POST', body:JSON.stringify({html})});
    if (turn === site.turn) showSitePreview('/api/v1/site-preview/' + id);
  } catch (e) {
    if (turn === site.turn) { showSitePreview(''); $('site-error').textContent = e.message; }
  }
}
document.addEventListener('click', event => {
  const open = event.target.closest('[data-site]');
  if (!open) return;
  const location = open.dataset.site;
  run(open, async () => {
    const node = state.nodes?.nodes.find(n => n.id === location);
    const view = await api('/sites/' + encodeURIComponent(location));
    const form = $('site-form');
    form.reset();
    site.location = location;
    site.saved = view.html;
    form.elements.html.value = view.html;
    $('site-editor-server').textContent = node ? (node.name ? node.name + ' · ' : '') + node.domain : 'Главный сервер' + (state.info?.domain ? ' · ' + state.info.domain : '');
    siteStatus(view);
    $('site-editor').showModal();
    await previewSite();
  });
});
$('site-form').elements.html.addEventListener('input', () => {
  clearTimeout(site.timer);
  site.timer = setTimeout(previewSite, 700);
});
$('site-generate').addEventListener('click', event => run(event.target, async () => {
  const f = $('site-form').elements;
  const {html} = await api('/site-generator', {method:'POST', body:JSON.stringify({title:f.title.value.trim(), topic:f.topic.value, lang:f.lang.value})});
  f.html.value = html;
  await previewSite();
}, 'site-error'));
$('site-file').addEventListener('change', event => {
  const input = event.target, file = input.files[0];
  if (!file) return;
  run(input, async () => {
    if (file.size > 512 * 1024) throw new Error(messages.invalid_site_page);
    let html;
    try { html = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer()); }
    catch { throw new Error('Файл не в кодировке UTF-8. Пересохраните его в UTF-8 и загрузите ещё раз.'); }
    $('site-form').elements.html.value = html;
    await previewSite();
  }, 'site-error').finally(() => { input.value = ''; });
});
async function saveSite(html) {
  const view = await api('/sites/' + encodeURIComponent(site.location), {method:'PUT', body:JSON.stringify({html})});
  site.saved = html;
  $('site-editor').close();
  notify(view.state === 'applied' ? (html ? 'Сайт-заглушка сохранён и уже показывается.' : 'Возвращён стандартный сайт-заглушка.') : view.state === 'waiting' ? 'Сохранено. Нода на связи применит изменение за несколько секунд.' : 'Сохранено. Страница применится после обновления ноды до 0.9.1.');
}
$('site-form').addEventListener('submit', event => {
  event.preventDefault();
  run(event.submitter, async () => {
    const html = $('site-form').elements.html.value;
    if (!html.trim()) throw new Error('Сгенерируйте страницу, загрузите файл или вставьте HTML.');
    await saveSite(html);
  }, 'site-error');
});
$('site-reset').addEventListener('click', event => {
  if (!confirm('Вернуть стандартную страницу? Сохранённая страница этого сервера удалится.')) return;
  run(event.target, () => saveSite(''), 'site-error');
});
