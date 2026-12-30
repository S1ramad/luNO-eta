// Maven Central limita las descargas; Google mantiene una copia oficial y se pregunta ahí primero.
val espejo = "https://maven-central.storage-download.googleapis.com/maven2/"
pluginManagement { repositories { google(); maven("https://maven-central.storage-download.googleapis.com/maven2/"); gradlePluginPortal() } }
dependencyResolutionManagement { repositories { google(); maven(espejo) } }
rootProject.name = "LunetaTele"
include(":app")
include(":movil")
