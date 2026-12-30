#!/usr/bin/env bash
# Builds an installable test APK with Ubuntu's own Android tools, without Google's SDK or any download.
# Packages: aapt apksigner zipalign dalvik-exchange libandroid-23-java android-framework-res libasm-java openjdk-21-jdk-headless
# For the version given to employees, use Android Studio or ./gradlew assembleRelease with the institution's key.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"; m="$here/app/src/main"; out="${1:-$here/build/offline}"; mkdir -p "$out"; t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT
J=/usr/share/java; res=/usr/share/android-framework-res/framework-res.apk; v="$(sed -nE "s/.*versionCode ([0-9]+); versionName '([^']+)'.*/\1 \2/p" "$here/app/build.gradle")"
sed 's/<manifest /<manifest package="dz.oures.tracking" /' "$m/AndroidManifest.xml" > "$t/AndroidManifest.xml"
mkdir -p "$t"/{gen,stub,cls,cls0}
aapt package -f -m -J "$t/gen" -M "$t/AndroidManifest.xml" -S "$m/res" -I "$res" -F "$t/a.apk" --min-sdk-version 26 --target-sdk-version 35 --version-code "${v% *}" --version-name "${v#* }" --auto-add-overlay
javac -nowarn -cp "$J/asm.jar" -d "$t/stub" "$here/offline/ApiStubs.java"; java -cp "$t/stub:$J/asm.jar" ApiStubs "$J/com.android.android-23.jar" "$t/android.jar"
javac -Xlint:-options -encoding UTF-8 -source 8 -target 8 -bootclasspath "$t/android.jar" -d "$t/cls" $(find "$t/gen" "$m/java" -name '*.java')
dalvik-exchange --dex --min-sdk-version=26 --output="$t/classes.dex" "$t/cls"
(cd "$t" && aapt add a.apk classes.dex > /dev/null); zipalign -f 4 "$t/a.apk" "$t/b.apk"
key="${OURES_KEYSTORE:-$out/test-only.jks}"; pw="${OURES_KEYSTORE_PASSWORD:-test-only}"
[[ -f "$key" ]] || keytool -genkeypair -keystore "$key" -storepass "$pw" -alias "${OURES_KEY_ALIAS:-test}" -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=OUReS tracking test build" 2> /dev/null
apksigner sign --ks "$key" --ks-pass "pass:$pw" --out "$out/oures-tracking-test.apk" "$t/b.apk"; apksigner verify --min-sdk-version 26 "$out/oures-tracking-test.apk"; ls -l "$out/oures-tracking-test.apk"
