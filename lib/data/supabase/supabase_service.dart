import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/config/supabase_config.dart';
import '../../core/errors/app_failure.dart';
import '../../core/utils/safe_logger.dart';

/// Serviço principal para operações Supabase
class SupabaseService {
  const SupabaseService._();

  /// Cliente Supabase (pode ser null em modo offline)
  static SupabaseClient? _getClient() {
    if (!SupabaseConfig.isConfigured) {
      SafeLogger.info('Modo offline: Supabase não configurado');
      return null;
    }
    return Supabase.instance.client;
  }

  /// Verifica se o usuário está autenticado
  static bool get isAuthenticated {
    final client = _getClient();
    return client != null && client.auth.currentUser != null;
  }

  /// Get current user session
  static Future<User?> getCurrentUser() async {
    final client = _getClient();
    if (client == null) return null;
    try {
      final session = await client.auth.getSession();
      return session.user;
    } catch (e) {
      SafeLogger.error('Erro ao obter usuário atual: $e');
      return null;
    }
  }

  /// Sign in with email and password
  static Future<User?> signIn({
    required String email,
    required String password,
  }) async {
    final client = _getClient();
    if (client == null) return null;
    try {
      final response = await client.auth.signInWithPassword(
        email: email,
        password: password,
      );
      SafeLogger.info('Usuário logado com sucesso');
      return response.user;
    } on AuthFailure catch (e) {
      SafeLogger.error('Falha na autenticação: ${e.message}');
      rethrow AppFailure.authFailure();
    } catch (e) {
      SafeLogger.error('Erro inesperado durante signIn: $e');
      rethrow AppFailure.unknownFailure();
    }
  }

  /// Sign up with email and password
  static Future<User?> signUp({
    required String email,
    required String password,
  }) async {
    final client = _getClient();
    if (client == null) return null;
    try {
      final response = await client.auth.signUp(
        email: email,
        password: password,
      );
      SafeLogger.info('Conta criada para: $email');
      return response.user;
    } on AuthFailure catch (e) {
      SafeLogger.error('Falha no cadastro: ${e.message}');
      rethrow AppFailure.authFailure();
    } catch (e) {
      SafeLogger.error('Erro inesperado durante signUp: $e');
      rethrow AppFailure.unknownFailure();
    }
  }

  /// Sign out
  static Future<void> signOut() async {
    final client = _getClient();
    if (client == null) return;
    try {
      await client.auth.signOut();
      SafeLogger.info('Usuário desconectado');
    } catch (e) {
      SafeLogger.error('Erro durante signOut: $e');
      rethrow AppFailure.authFailure();
    }
  }

  /// Send password reset email
  static Future<void> resetPassword({
    required String email,
  }) async {
    final client = _getClient();
    if (client == null) return;
    try {
      await client.auth.resetPasswordForEmail(email);
      SafeLogger.info('Email de reset enviado para: $email');
    } catch (e) {
      SafeLogger.error('Erro ao enviar reset de senha: $e');
      rethrow AppFailure.authFailure();
    }
  }

  /// Upload file to storage
  static Future<String> uploadFile({
    required String path,
    required List<int> data,
    required String bucket,
  }) async {
    final client = _getClient();
    if (client == null = null) throw Exception('Supabase not configured');
    try {
      final fileName = '${DateTime.now().millisecondsSinceEpoch}.png';
      final fullPath = '$path/$fileName';
      await client.storage.from(bucket).uploadBinary(
        fullPath,
        data,
        fileOptions: const FileOptions(
          cacheControl: '3600',
          upsert: false,
        ),
      );
      // Return public URL
      final url = client.storage.from(bucket).getPublicUrl(fullPath);
      return url;
    } catch (e) {
      SafeLogger.error('Erro ao fazer upload de arquivo: $e');
      rethrow AppFailure.storageFailure();
    }
  }

  /// Fetch data from table
  static Future<List<Map<String, dynamic>>> fetchTable({
    required String table,
  }) async {
    final client = _getClient();
    if (client == null) return [];
    try {
      final response = await client.from(table).select();
      return List<Map<String, dynamic>>.from(response);
    } catch (e) {
      SafeLogger.error('Erro ao buscar tabela $table: $e');
      return [];
    }
  }

  /// Insert data into table
  static Future<Map<String, dynamic>?> insertTable({
    required String table,
    required Map<String, dynamic> data,
  }) async {
    final client = _getClient();
    if (client == null) return null;
    try {
      final response = await client.from(table).insert(data).select();
      if (response.isNotEmpty) {
        return response.first;
      }
      return null;
    } catch (e) {
      SafeLogger.error('Erro ao inserir na tabela $table: $e');
      return null;
    }
  }

  /// Update data in table
  static Future<bool> updateTable({
    required String table,
    required Map<String, dynamic> data,
    required String id,
    required String idColumn,
  }) async {
    final client = _getClient();
    if (client == null) return false;
    try {
      await client.from(table).update(data).eq(idColumn, id);
      return true;
    } catch (e) {
      SafeLogger.error('Erro ao atualizar na tabela $table: $e');
      return false;
    }
  }

  /// Delete data from table
  static Future<bool> deleteTable({
    required String table,
    required String id,
    required String idColumn,
  }) async {
    final client = _getClient();
    if (client == null) return false;
    try {
      await client.from(table).delete().eq(idColumn, id);
      return true;
    } catch (e) {
      SafeLogger.error('Erro ao deletar da tabela $table: $e');
      return false;
    }
  }
}

/// Extensão de provider para facilitar o uso
extension SupabaseServiceExtension on WidgetRef {
  /// Convenience wrapper for fetching tables
  Future<List<Map<String, dynamic>>> supaFetchTable({
    required String table,
  }) async {
    return SupabaseService.fetchTable(table: table);
  }

  /// Convenience wrapper for inserting
  Future<Map<String, dynamic>?> supaInsertTable({
    required String table,
    required Map<String, dynamic> data,
  }) async {
    return SupabaseService.insertTable(table: table, data: data);
  }

  /// Convenience wrapper for updating
  Future<bool> supaUpdateTable({
    required String table,
    required Map<String, dynamic> data,
    required String id,
    required String idColumn,
  }) async {
    return SupabaseService.updateTable(
      table: table,
      data: data,
      id: id,
      idColumn: idColumn,
    );
  }

  /// Convenience wrapper for deleting
  Future<bool> supaDeleteTable({
    required String table,
    required String id,
    required String idColumn,
  }) async {
    return SupabaseService.deleteTable(
      table: table,
      id: id,
      idColumn: idColumn,
    );
  }
}