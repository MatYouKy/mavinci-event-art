/*
 * Mavinci na Apple Watch (u362) — aplikacja na zegarek i komplikacja na tarczy, dodawane przy `expo prebuild` (EAS Build).
 *
 * Szybki wpis głosem z zegarka (spotkanie, zadanie, zapytanie — `docs/voice-capture.md`). Kod SwiftUI w `mobile/watch/`:
 *  - `MavinciWatch` — aplikacja na zegarek (watchOS 10+, jeden cel „Watch App”, `WKApplication`), osadzona w aplikacji
 *    na iPhone'a („Embed Watch Content” → `Watch/`); ikona — ikona aplikacji Mavinci zmniejszona do koła tarczy,
 *  - `MavinciWatchWidgets` — rozszerzenie WidgetKit zegarka (komplikacja i Smart Stack), osadzone w aplikacji na zegarek.
 * Sygnet w obu katalogach zasobów — symbol z Findera na Macu (`desktop/mac/Resources/FinderSymbol.xcassets`), krój nagłówków
 * MBF Atom — `src/assets/fonts/mbf-atom-v5.ttf` (jedno źródło; kopiowane przy każdym prebuildzie).
 *
 * Klucz zegarka przekazuje aplikacja na iPhonie (moduł `modules/mavinci-watch`, WatchConnectivity) — zegarek nie ma
 * uprawnień ani grupy aplikacji. Wersję i numer kompilacji zegarek bierze z Info.plist aplikacji na iPhone'a (faza skryptu
 * na końcu obu celów) — App Store wymaga zgodności, a EAS ustawia numer kompilacji w Info.plist aplikacji.
 *
 * EAS: oba cele w `extra.eas.build.experimental.ios.appExtensions` — certyfikat i profile dla
 * `com.mavinci.crm.watchkitapp` i `com.mavinci.crm.watchkitapp.widgets`. Wymaga nowej wersji aplikacji (EAS Build) —
 * aktualizacja OTA jej nie doda.
 */

const fs = require('fs');
const path = require('path');
const { withDangerousMod, withXcodeProject } = require('expo/config-plugins');

const WATCH = 'MavinciWatch';
const WIDGETS = 'MavinciWatchWidgets';
const WATCHOS = '10.0';
const FONT = 'mbf-atom-v5.ttf';
const SYMBOL = 'mavinci.signet.symbolset';
const COMPANION_PLACEHOLDER = '$(MAVINCI_COMPANION_BUNDLE_ID)';

const watchBundleId = (config) => `${config.ios.bundleIdentifier}.watchkitapp`;
const widgetsBundleId = (config) => `${watchBundleId(config)}.widgets`;

const sourceDir = (projectRoot, name) => path.join(projectRoot, 'watch', name);
const symbolDir = (projectRoot) => path.resolve(projectRoot, '..', 'desktop', 'mac', 'Resources', 'FinderSymbol.xcassets', SYMBOL);
const fontFile = (projectRoot) => path.join(projectRoot, 'src', 'assets', 'fonts', FONT);

function swiftFiles(projectRoot, name) {
  const dir = sourceDir(projectRoot, name);
  if (!fs.existsSync(dir)) throw new Error(`[withMavinciWatch] Brak źródeł ${dir} (EAS musi wysłać całe repozytorium).`);
  const files = fs.readdirSync(dir).filter((file) => file.endsWith('.swift')).sort();
  if (!files.length) throw new Error(`[withMavinciWatch] Brak plików Swift w ${dir}.`);
  return files;
}

/** Źródła, Info.plist, zasoby (z sygnetem) i krój w `ios/MavinciWatch/` i `ios/MavinciWatchWidgets/` — zawsze od nowa. */
const withWatchFiles = (config) => withDangerousMod(config, ['ios', async (cfg) => {
  const root = cfg.modRequest.projectRoot;
  const ios = cfg.modRequest.platformProjectRoot;
  const symbol = symbolDir(root);
  if (!fs.existsSync(symbol)) throw new Error(`[withMavinciWatch] Brak symbolu ${symbol} (EAS musi wysłać całe repozytorium).`);
  const font = fontFile(root);
  if (!fs.existsSync(font)) throw new Error(`[withMavinciWatch] Brak kroju ${font}.`);
  for (const name of [WATCH, WIDGETS]) {
    swiftFiles(root, name);
    const target = path.join(ios, name);
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(sourceDir(root, name), target, { recursive: true });
    fs.cpSync(symbol, path.join(target, 'Assets.xcassets', SYMBOL), { recursive: true });
  }
  fs.copyFileSync(font, path.join(ios, WATCH, FONT));
  // Aplikacja na iPhone'a, z którą zegarek jest sparowany.
  const plist = path.join(ios, WATCH, `${WATCH}-Info.plist`);
  const text = fs.readFileSync(plist, 'utf8');
  if (!text.includes(COMPANION_PLACEHOLDER)) throw new Error('[withMavinciWatch] Info.plist zegarka bez WKCompanionAppBundleIdentifier.');
  fs.writeFileSync(plist, text.split(COMPANION_PLACEHOLDER).join(cfg.ios.bundleIdentifier));
  return cfg;
}]);

const quote = (value) => `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const plain = (value) => String(value).replace(/^"|"$/g, '');

/** Wersja i numer kompilacji z Info.plist aplikacji na iPhone'a (wartości wpisane przez EAS; zmienne `$(…)` — pomijane). */
const versionScript = (appInfoPlist) => [
  '# Mavinci: wersja i numer kompilacji jak w aplikacji na iPhone (App Store wymaga zgodności aplikacji na zegarek).',
  `APP_PLIST="\${SRCROOT}/${appInfoPlist}"`,
  'PLIST="${TARGET_BUILD_DIR}/${INFOPLIST_PATH}"',
  'if [ ! -f "$APP_PLIST" ] || [ ! -f "$PLIST" ]; then exit 0; fi',
  'VERSION=$(/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$APP_PLIST" 2>/dev/null || true)',
  'BUILD=$(/usr/libexec/PlistBuddy -c "Print :CFBundleVersion" "$APP_PLIST" 2>/dev/null || true)',
  'case "$VERSION" in ""|*\'$(\'*) ;; *) /usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VERSION" "$PLIST" ;; esac',
  'case "$BUILD" in ""|*\'$(\'*) ;; *) /usr/libexec/PlistBuddy -c "Set :CFBundleVersion $BUILD" "$PLIST" ;; esac',
  '',
].join('\n');

/** Cele `MavinciWatch` i `MavinciWatchWidgets` w projekcie Xcode; aplikacja na zegarek osadzona w aplikacji na iPhone'a. */
const withWatchTargets = (config) => withXcodeProject(config, (cfg) => {
  const project = cfg.modResults;
  const objects = project.hash.project.objects;
  const nativeTargets = objects.PBXNativeTarget || {};
  // Cele już są (prebuild bez `--clean`).
  const existing = Object.keys(nativeTargets)
    .some((key) => !key.endsWith('_comment') && [WATCH, WIDGETS].includes(plain(nativeTargets[key].name)));
  if (existing) return cfg;

  const root = cfg.modRequest.projectRoot;
  const firstProject = project.getFirstProject();
  const projectUuid = firstProject.uuid;
  const pbxProject = firstProject.firstProject;
  const appTarget = project.getFirstTarget();
  const configurations = project.pbxXCBuildConfigurationSection();
  const configurationLists = project.pbxXCConfigurationList();

  // Zespół i Info.plist aplikacji (gdy prebuild zna zespół; na EAS ustawia go podpisywanie).
  let team = null;
  let appInfoPlist = null;
  for (const entry of configurationLists[appTarget.firstTarget.buildConfigurationList]?.buildConfigurations || []) {
    const settings = configurations[entry.value]?.buildSettings || {};
    if (settings.DEVELOPMENT_TEAM) team = settings.DEVELOPMENT_TEAM;
    if (settings.INFOPLIST_FILE) appInfoPlist = plain(settings.INFOPLIST_FILE);
  }
  if (!appInfoPlist) throw new Error('[withMavinciWatch] Nie znaleziono Info.plist aplikacji.');

  const add = (section, object, comment) => {
    const uuid = project.generateUuid();
    objects[section] = objects[section] || {};
    objects[section][uuid] = object;
    objects[section][`${uuid}_comment`] = comment;
    return uuid;
  };
  const fileReference = (name, type) => add('PBXFileReference', {
    isa: 'PBXFileReference', lastKnownFileType: quote(type), path: quote(name), sourceTree: quote('<group>'),
  }, name);
  const productReference = (name, type) => add('PBXFileReference', {
    isa: 'PBXFileReference', explicitFileType: quote(type), includeInIndex: 0, path: quote(name), sourceTree: 'BUILT_PRODUCTS_DIR',
  }, name);
  const buildFile = (fileRef, name, phaseName, embed = false) => {
    const object = { isa: 'PBXBuildFile', fileRef, fileRef_comment: name };
    if (embed) object.settings = { ATTRIBUTES: ['RemoveHeadersOnCopy'] };
    const comment = `${name} in ${phaseName}`;
    return { value: add('PBXBuildFile', object, comment), comment };
  };
  const phase = (section, comment, files, extra = {}) => ({
    value: add(section, { isa: section, buildActionMask: 2147483647, files, runOnlyForDeploymentPostprocessing: 0, ...extra }, comment),
    comment,
  });
  const scriptPhase = () => phase('PBXShellScriptBuildPhase', 'Wersja jak w aplikacji na iPhone', [], {
    alwaysOutOfDate: 1,
    inputFileListPaths: [],
    inputPaths: [quote('$(TARGET_BUILD_DIR)/$(INFOPLIST_PATH)'), quote(`$(SRCROOT)/${appInfoPlist}`)],
    name: quote('Wersja jak w aplikacji na iPhone'),
    outputFileListPaths: [],
    outputPaths: [],
    shellPath: '/bin/sh',
    shellScript: JSON.stringify(versionScript(appInfoPlist)),
  });
  const dependency = (targetUuid, name) => {
    const proxy = add('PBXContainerItemProxy', {
      isa: 'PBXContainerItemProxy', containerPortal: projectUuid, containerPortal_comment: 'Project object', proxyType: 1,
      remoteGlobalIDString: targetUuid, remoteInfo: quote(name),
    }, 'PBXContainerItemProxy');
    return {
      value: add('PBXTargetDependency', {
        isa: 'PBXTargetDependency', target: targetUuid, target_comment: name, targetProxy: proxy, targetProxy_comment: 'PBXContainerItemProxy',
      }, 'PBXTargetDependency'),
      comment: 'PBXTargetDependency',
    };
  };
  const productsGroup = project.findPBXGroupKey({ name: 'Products' });
  const mainGroup = objects.PBXGroup[pbxProject.mainGroup];

  const version = cfg.version || '1.0.0';
  const build = String(cfg.ios?.buildNumber || '1');
  const settingsFor = (name, configuration, extra) => ({
    CLANG_ENABLE_MODULES: 'YES',
    CODE_SIGN_STYLE: 'Automatic',
    CURRENT_PROJECT_VERSION: quote(build),
    ENABLE_USER_SCRIPT_SANDBOXING: 'NO',
    GENERATE_INFOPLIST_FILE: 'NO',
    INFOPLIST_FILE: quote(`${name}/${name}-Info.plist`),
    MARKETING_VERSION: quote(version),
    PRODUCT_NAME: quote('$(TARGET_NAME)'),
    SDKROOT: 'watchos',
    SKIP_INSTALL: 'YES',
    SUPPORTED_PLATFORMS: quote('watchos watchsimulator'),
    SWIFT_ACTIVE_COMPILATION_CONDITIONS: configuration === 'Debug' ? 'DEBUG' : quote(''),
    SWIFT_OPTIMIZATION_LEVEL: configuration === 'Debug' ? quote('-Onone') : quote('-O'),
    SWIFT_VERSION: '5.0',
    TARGETED_DEVICE_FAMILY: '4',
    WATCHOS_DEPLOYMENT_TARGET: WATCHOS,
    ...(team ? { DEVELOPMENT_TEAM: team } : {}),
    ...extra,
  });

  /** Cel watchOS: grupa plików, fazy, konfiguracje; zwraca identyfikator celu i plik produktu. */
  const addTarget = ({ name, productName, productType, fileType, sources, resources, extraPhases, dependencies, settings }) => {
    const files = [...sources.map((file) => [file, 'sourcecode.swift']), [`${name}-Info.plist`, 'text.plist.xml'],
      ['Assets.xcassets', 'folder.assetcatalog'], ...resources.filter((file) => file !== 'Assets.xcassets').map((file) => [file, 'file'])];
    const references = Object.fromEntries(files.map(([file, type]) => [file, fileReference(file, type)]));
    const group = add('PBXGroup', {
      isa: 'PBXGroup', children: files.map(([file]) => ({ value: references[file], comment: file })), path: quote(name), sourceTree: quote('<group>'),
    }, name);
    mainGroup.children.push({ value: group, comment: name });

    const product = productReference(productName, fileType);
    if (productsGroup) objects.PBXGroup[productsGroup].children.push({ value: product, comment: productName });

    const buildPhases = [
      phase('PBXSourcesBuildPhase', 'Sources', sources.map((file) => buildFile(references[file], file, 'Sources'))),
      phase('PBXFrameworksBuildPhase', 'Frameworks', []),
      phase('PBXResourcesBuildPhase', 'Resources', resources.map((file) => buildFile(references[file], file, 'Resources'))),
      ...extraPhases,
      scriptPhase(),
    ];
    const configurationUuids = ['Debug', 'Release'].map((configuration) => ({
      value: add('XCBuildConfiguration', { isa: 'XCBuildConfiguration', buildSettings: settingsFor(name, configuration, settings), name: configuration }, configuration),
      comment: configuration,
    }));
    const listComment = `Build configuration list for PBXNativeTarget "${name}"`;
    const list = add('XCConfigurationList', {
      isa: 'XCConfigurationList', buildConfigurations: configurationUuids, defaultConfigurationIsVisible: 0, defaultConfigurationName: 'Release',
    }, listComment);
    const target = add('PBXNativeTarget', {
      isa: 'PBXNativeTarget',
      buildConfigurationList: list,
      buildConfigurationList_comment: listComment,
      buildPhases,
      buildRules: [],
      dependencies,
      name: quote(name),
      productName: quote(name),
      productReference: product,
      productReference_comment: productName,
      productType: quote(productType),
    }, name);
    pbxProject.targets.push({ value: target, comment: name });
    return { target, product };
  };

  // Komplikacja (rozszerzenie WidgetKit zegarka).
  const widgets = addTarget({
    name: WIDGETS,
    productName: `${WIDGETS}.appex`,
    productType: 'com.apple.product-type.app-extension',
    fileType: 'wrapper.app-extension',
    sources: swiftFiles(root, WIDGETS),
    resources: ['Assets.xcassets'],
    extraPhases: [],
    dependencies: [],
    settings: {
      APPLICATION_EXTENSION_API_ONLY: 'YES',
      LD_RUNPATH_SEARCH_PATHS: quote('$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks'),
      PRODUCT_BUNDLE_IDENTIFIER: quote(widgetsBundleId(cfg)),
    },
  });

  // Aplikacja na zegarek z komplikacją w „Embed Foundation Extensions” (PlugIns).
  const watch = addTarget({
    name: WATCH,
    productName: `${WATCH}.app`,
    productType: 'com.apple.product-type.application',
    fileType: 'wrapper.application',
    sources: swiftFiles(root, WATCH),
    resources: ['Assets.xcassets', FONT],
    extraPhases: [phase('PBXCopyFilesBuildPhase', 'Embed Foundation Extensions', [buildFile(widgets.product, `${WIDGETS}.appex`, 'Embed Foundation Extensions', true)], {
      dstPath: quote(''), dstSubfolderSpec: 13, name: quote('Embed Foundation Extensions'),
    })],
    dependencies: [dependency(widgets.target, WIDGETS)],
    settings: {
      ASSETCATALOG_COMPILER_APPICON_NAME: 'AppIcon',
      LD_RUNPATH_SEARCH_PATHS: quote('$(inherited) @executable_path/Frameworks'),
      PRODUCT_BUNDLE_IDENTIFIER: quote(watchBundleId(cfg)),
    },
  });

  // Aplikacja na iPhone'a: „Embed Watch Content” zaraz po „Resources” (przed skryptami React Native i CocoaPods — na końcu
  // listy faz Xcode 15+ zgłasza cykl zależności) i zależność od celu zegarka.
  const embed = phase('PBXCopyFilesBuildPhase', 'Embed Watch Content', [buildFile(watch.product, `${WATCH}.app`, 'Embed Watch Content', true)], {
    dstPath: quote('$(CONTENTS_FOLDER_PATH)/Watch'), dstSubfolderSpec: 16, name: quote('Embed Watch Content'),
  });
  const appPhases = appTarget.firstTarget.buildPhases;
  const resourcesIndex = appPhases.findIndex((entry) => entry.comment === 'Resources');
  appPhases.splice(resourcesIndex >= 0 ? resourcesIndex + 1 : appPhases.length, 0, embed);
  appTarget.firstTarget.dependencies = appTarget.firstTarget.dependencies || [];
  appTarget.firstTarget.dependencies.push(dependency(watch.target, WATCH));
  return cfg;
});

/** EAS: certyfikat i profile dla aplikacji na zegarek i komplikacji (rodzic — aplikacja na iPhone'a / na zegarek). */
const withEasWatch = (config) => {
  config.extra = config.extra || {};
  config.extra.eas = config.extra.eas || {};
  config.extra.eas.build = config.extra.eas.build || {};
  config.extra.eas.build.experimental = config.extra.eas.build.experimental || {};
  config.extra.eas.build.experimental.ios = config.extra.eas.build.experimental.ios || {};
  const ios = config.extra.eas.build.experimental.ios;
  const list = Array.isArray(ios.appExtensions) ? ios.appExtensions.filter((entry) => ![WATCH, WIDGETS].includes(entry.targetName)) : [];
  list.push(
    { targetName: WATCH, bundleIdentifier: watchBundleId(config), parentBundleIdentifier: config.ios.bundleIdentifier, entitlements: {} },
    { targetName: WIDGETS, bundleIdentifier: widgetsBundleId(config), parentBundleIdentifier: watchBundleId(config), entitlements: {} },
  );
  ios.appExtensions = list;
  return config;
};

module.exports = function withMavinciWatch(config) {
  if (!config.ios?.bundleIdentifier) throw new Error('[withMavinciWatch] Brak ios.bundleIdentifier w app.json.');
  config = withEasWatch(config);
  config = withWatchFiles(config);
  config = withWatchTargets(config);
  return config;
};
