import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:lumen/core/theme/lumen_colors.dart';
import 'package:lumen/main.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  setUpAll(() {
    GoogleFonts.config.allowRuntimeFetching = false;
  });

  testWidgets('Renderiza Lumen em pt-BR com navegação e privacidade', (
    tester,
  ) async {
    await tester.pumpWidget(const ProviderScope(child: LumenApp()));
    await tester.pumpAndSettle();

    expect(find.text('Lumen'), findsOneWidget);
    expect(find.text('Clareza em cada centavo'), findsOneWidget);
    expect(find.text('R\$ 4.285,90'), findsOneWidget);

    // Verifica 4 itens da barra inferior
    expect(find.text('Início'), findsOneWidget);
    expect(find.text('Lançamentos'), findsOneWidget);
    expect(find.text('Projeção'), findsOneWidget);
    expect(find.text('Assistente'), findsOneWidget);

    // Tema escuro padrão
    final materialApp = tester.widget<MaterialApp>(find.byType(MaterialApp));
    expect(materialApp.themeMode, ThemeMode.dark);
    expect(
      materialApp.darkTheme?.scaffoldBackgroundColor,
      LumenColors.backgroundDark,
    );

    // Alternar modo privacidade oculta o saldo
    await tester.tap(find.byTooltip('Ocultar valores'));
    await tester.pumpAndSettle();
    expect(find.text('R\$ •••••'), findsOneWidget);

    // Navegar para aba Projeção
    await tester.tap(find.text('Projeção'));
    await tester.pumpAndSettle();
    expect(find.text('Linha do tempo de fluxo de caixa'), findsOneWidget);

    // Abrir lançamento rápido pelo botão central
    await tester.tap(find.byTooltip('Lançamento rápido'));
    await tester.pumpAndSettle();
    expect(find.text('Lançamento rápido'), findsWidgets);
  });
}
