# Mavinci na Apple Watch — moduł natywny aplikacji na iPhone'a (WatchConnectivity: klucz szybkiego wpisu dla zegarka).
# Nazwa poda inna niż cel aplikacji na zegarek `MavinciWatch` (mobile/plugins/withMavinciWatch.js).
Pod::Spec.new do |s|
  s.name           = 'MavinciWatchBridge'
  s.version        = '1.0.0'
  s.summary        = 'Mavinci na Apple Watch (WatchConnectivity)'
  s.description    = 'Przekazuje aplikacji Mavinci na zegarku osobisty klucz szybkiego wpisu głosem i odbiera jej prośby o nowy klucz.'
  s.author         = 'Mavinci'
  s.homepage       = 'https://mavinci.pl'
  s.license        = { :type => 'Proprietary' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = ['WatchConnectivity']
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
  s.source_files = '**/*.{h,m,swift}'
end
