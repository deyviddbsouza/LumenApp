/// Configuração de conexão com o Supabase lida via `--dart-define`.
class SupabaseConfig {
  const SupabaseConfig._();

  static const String url = String.fromEnvironment('SUPABASE_URL');
  static const String publishableKey = String.fromEnvironment(
    'SUPABASE_PUBLISHABLE_KEY',
  );

  static bool get isConfigured =>
      url.isNotEmpty && publishableKey.isNotEmpty;
}
