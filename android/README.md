# Android APK

`neon-arena-1.1.apk` — готовая debug-подписанная сборка WebView-обёртки (versionCode 2).

> Старый `neon-arena.apk` (v1.0) мог быть скачан из чата и падает при запуске
> из-за отсутствующих вложенных классов `MainActivity`. Используйте только
> `neon-arena-1.1.apk`; в главном меню отображается `v1.1`.
Игра лежит в `assets/www`, управление включается через `?touch=1`.

## Установка

```bash
adb install -r android/neon-arena-1.1.apk
```

Либо скопируйте APK на устройство и откройте (понадобится разрешить установку
из неизвестных источников).

## Сборка

```bash
./tools/setup-android-sdk.sh    # один раз: build-tools 34, platform 34, platform-tools
./tools/build-apk.sh            # соберёт android/neon-arena-1.1.apk
```

SDK скачивается напрямую с dl.google.com в `tools/android-sdk` (в git не входит).
Нужен JDK 17 и Python 3 для добавления `classes.dex` в APK.

- minSdk 23, targetSdk 34
- landscape, immersive fullscreen, keep-screen-on
- WebView открывает локальные assets, без INTERNET permission
- кнопка «Назад»: пауза/выход из экранов, из главного меню — выход
