# Управляемые изменения TrustTunnel

Источник: https://github.com/TrustTunnel/TrustTunnel

Закреплённая база: тег `v1.3.1`, commit `113cdc89559b9d2698e1477b3d0af89e95c0b7cf`. Лицензия upstream: Apache-2.0, копия рядом в `LICENSE.TrustTunnel`. Проект панели независим от разработчиков TrustTunnel.

Управляемый бинарник явно помечает версию суффиксом `-admin-preview.5-quic.2`, чтобы не выдавать изменённую сборку за официальный релиз. `quic.1` обозначает исправление порядка HTTP/3-ответов, `quic.2` добавляет настройку UDP-буферов; managed API и формат состояния сохраняются.

Патч `patches/0001-reload-credentials.patch` изменяет исходные файлы upstream:

- Добавляет замену реестра аутентификации во время работы.
- При SIGHUP читает TLS и пользователей; невалидные данные отклоняются без остановки VPN.
- Обновляет перечень пользователей в `/clients`.
- Сохраняет текущие счётчики соединений при обновлении списка, удалении и повторном добавлении тех же credentials.
- Повторно проверяет SNI-аутентификацию для новых запросов на уже открытом соединении.

Первый патч сам по себе не завершает передающие данные потоки и не применяет скорость. Второй патч `0002-managed-control-and-traffic.patch` добавляет Unix API, общий лимитер двух направлений, адресное закрытие транспортов и потоков и сохранение/восстановление политик. Третий патч `0003-managed-expiry.patch` добавляет сохраняемый срок доступа, отказ новых запросов и закрытие активных транспортов независимо от панели. Четвёртый патч `0004-durable-monthly-quota.patch` добавляет общую месячную квоту, журнал с предварительным резервированием и сохраняемую историю; контракт — в [QUOTAS.md](../docs/QUOTAS.md). Подробный контракт — в [CONTROL.md](../docs/CONTROL.md), срок и ограничения отката — в [EXPIRY.md](../docs/EXPIRY.md).

Параметры основного процесса, включая глобальные значения лимитов, не перечитываются. Аутентификация должна быть включена уже при запуске endpoint. Без managed-флагов сохраняется поведение первого патча; с ними пользователями управляет только локальный API, SIGHUP обновляет TLS.

Применение:

```sh
git clone https://github.com/TrustTunnel/TrustTunnel.git research/upstream
git -C research/upstream checkout 113cdc89559b9d2698e1477b3d0af89e95c0b7cf
git -C research/upstream apply ../../upstream/patches/0001-reload-credentials.patch
git -C research/upstream apply ../../upstream/patches/0002-managed-control-and-traffic.patch
git -C research/upstream apply ../../upstream/patches/0003-managed-expiry.patch
git -C research/upstream apply ../../upstream/patches/0004-durable-monthly-quota.patch
git -C research/upstream apply ../../upstream/patches/0005-remove-managed-users.patch
git -C research/upstream apply ../../upstream/patches/0006-dependency-security-updates.patch
git -C research/upstream apply ../../upstream/patches/0007-block-bittorrent.patch
git -C research/upstream apply ../../upstream/patches/0008-http3-deferred-response.patch
git -C research/upstream apply ../../upstream/patches/0009-quic-socket-buffers.patch
git -C research/upstream apply ../../upstream/patches/0010-url-security-update.patch
git -C research/upstream apply ../../upstream/patches/0011-serde-json-security-update.patch
docker build -t tt-upstream-test -f deploy/ci/upstream.Dockerfile deploy/ci
docker run --rm -v "$PWD/research/upstream:/src" tt-upstream-test \
  bash -c 'cargo fmt --all -- --check && cargo clippy --locked -- -D warnings && cargo test --locked --workspace'
```

Нельзя применять патчи к произвольному master. В CI проверяются настоящие TLS H2 и QUIC H3 подключения и связка Go API → Unix RPC → endpoint. Матрица официальных мобильных/настольных клиентов, VM и полный установщик ещё впереди. Сборка с managed-флагами экспериментальная; не заменять ею работающий сервер до приёмки.

Патч `0005-remove-managed-users.patch` добавляет capability `remove_user` и версионированную команду удаления. Сессии и credentials отзываются после сохранения managed state; журнал расхода сохраняется. Повтор по отсутствующему ID не удаляет нового пользователя с тем же именем.

Патч `0008-http3-deferred-response.patch` сохраняет отложенные заголовки ответа до отправки, в том числе после уничтожения sink и при отсутствии новых UDP-пакетов. FIN и DATA не опережают HEADERS; повтор после `StreamBlocked` ждёт увеличения доступного окна вместо цикла с загрузкой CPU. Три регрессионных теста используют настоящий локальный QUIC endpoint с ограниченным окном: health check, неудачный CONNECT и UDP echo. [Причина обрыва и проверка](../docs/HTTP3.md).

Патч `0009-quic-socket-buffers.patch` запрашивает через `SO_RCVBUF`/`SO_SNDBUF` буферы QUIC-сокета по 4 МиБ, если фактический размер меньше. Лимиты ОС сохраняются; ошибки настройки не останавливают VPN. Журнал содержит фактические размеры, которые Linux может показывать удвоенными из-за учёта служебных данных. Тесты используют реальные UDP-сокеты: увеличение маленьких очередей, передача пакета и повторная настройка без изменения полученных размеров. Подробности диагностики скорости — в [HTTP3.md](../docs/HTTP3.md#низкая-скорость-и-udp-буферы).

Патч `0006-dependency-security-updates.patch` меняет `Cargo.lock` и одну строку `lib/src/icmp_forwarder.rs` (`AsyncFd::register` вместо устаревшего небезопасного `AsyncFd::new`, RUSTSEC-2026-0386): h2 0.4.20, rustls 0.23.46, rustls-webpki 0.103.17, webpki-roots 1.0.12, tokio 1.54.1, rustix 1.1.6, quinn-proto 0.11.19, quinn-udp 0.5.16 — исправления известных уязвимостей (RustSec). Остаётся h2 0.3.27 (прямая зависимость upstream, исправления для ветки 0.3 нет; уязвимость низкой важности) — CI проверяет остальное `cargo audit`.

Патч `0011-serde-json-security-update.patch` меняет только `Cargo.lock`: serde_json 1.0.151 → 1.0.157 (RUSTSEC-2026-0649, -0650, -0659: переполнение стека на вложенном JSON, пропуск проверки `RawValue`, не-UTF-8 в сообщении об ошибке) и новая зависимость serde_json — foldhash 0.2.0.

Патч `0007-block-bittorrent.patch` добавляет блокировку BitTorrent (`lib/src/p2p_filter.rs`): TCP-поток пользователя, который начинается с рукопожатия BitTorrent или HTTP-анонса трекеру (`GET …announce?info_hash=`), закрывается; UDP-датаграммы DHT (KRPC) и UDP-трекеров отбрасываются. Переключатель — команда `{"op":"policy","block_bittorrent":bool}` управляющего сокета; значение хранится в состоянии endpoint (поле пишется, только когда блокировка выключена) и видно в `status` как `policy` со счётчиками `blocked_streams` и `blocked_datagrams`.
