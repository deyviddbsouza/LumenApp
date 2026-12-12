import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/config/supabase_config.dart';

/// Provider seguro para o cliente Supabase (retorna null quando não configurado em testes/offline).
final supabaseClientProvider = Provider<SupabaseClient?>((ref) {
  if (!SupabaseConfig.isConfigured) {
    return null;
  }
  return Supabase.instance.client;
});

/// Provider de estado de autenticação
final authStateChangesProvider = StreamProvider((ref) {
  final client = ref.read(supabaseClientProvider);
  if (client == null) {
    return const Stream.empty();
  }
  return client.auth.onAuthStateChanged;
});

/// Provider do usuário atual
final userProvider = FutureProvider((ref) {
  final client = ref.read(supabaseClientProvider);
  if (client == null) {
    return Future.value(null);
  }
  return client.auth.getSession();
});
