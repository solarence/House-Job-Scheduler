window.APP_SETTINGS = {
    appTitle: "Household Job System",
    viewerName: "Jade",
    adminName: "Todd",

    // How QR code links pick their base address:
    // "auto"   -> uses current page origin (good if you open via LAN IP or domain)
    // "local"  -> forces localUrl below (best when viewing on localhost but scanning on Wi-Fi)
    // "public" -> forces publicUrl below (best for public domain / tunnel / port-forwarded IP)
    addressMode: "auto",
    localUrl: "http://192.168.1.151:8182",
    publicUrl: "https://chores.example.com"
};