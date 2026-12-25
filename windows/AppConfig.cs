namespace PSCorpDesktop;

internal static class AppConfig
{
    // Diganti otomatis oleh GitHub Actions dari secret GAS_URL dan variabel PAGES_URL.
    public const string GasUrl = "__GAS_URL__";
    public const string PagesUrl = "__PAGES_URL__";
    public const string AppName = "Keuangan PSCorp";
    public const string Host = "app.keuangan";
}
