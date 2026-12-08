import 'package:material_ui/material_ui.dart';
import 'package:go_router/go_router.dart';

import '../../../core/l10n/l10n_extension.dart';
import '../../../core/router/app_routes.dart';
import '../../../core/theme/lumen_colors.dart';

/// Shell principal com 4 itens na navegação inferior e botão central de lançamento rápido (Seção 9).
class LumenShellScaffold extends StatelessWidget {
  const LumenShellScaffold({
    required this.navigationShell,
    super.key,
  });

  final StatefulNavigationShell navigationShell;

  void _onSelectTab(int index) {
    navigationShell.goBranch(
      index,
      initialLocation: index == navigationShell.currentIndex,
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final barColor = isDark ? LumenColors.surfaceDark : LumenColors.surfaceLight;

    return Scaffold(
      body: navigationShell,
      floatingActionButton: Semantics(
        button: true,
        label: l10n.quickLaunchTooltip,
        child: SizedBox(
          width: 60,
          height: 60,
          child: FloatingActionButton(
            heroTag: 'lumen_quick_launch_fab',
            tooltip: l10n.quickLaunchTooltip,
            backgroundColor: LumenColors.primaryAmber,
            foregroundColor: LumenColors.backgroundDark,
            shape: const CircleBorder(),
            elevation: 4,
            onPressed: () => context.push(AppRoutes.quickLaunch),
            child: const Icon(Icons.add_rounded, size: 30),
          ),
        ),
      ),
      floatingActionButtonLocation: FloatingActionButtonLocation.centerDocked,
      bottomNavigationBar: BottomAppBar(
        color: barColor,
        shape: const CircularNotchedRectangle(),
        notchMargin: 8,
        padding: const EdgeInsets.symmetric(horizontal: 8),
        height: 72,
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceAround,
          children: [
            _NavItem(
              icon: Icons.brightness_5_rounded,
              label: l10n.navHome,
              selected: navigationShell.currentIndex == 0,
              onTap: () => _onSelectTab(0),
            ),
            _NavItem(
              icon: Icons.swap_horiz_rounded,
              label: l10n.navTransactions,
              selected: navigationShell.currentIndex == 1,
              onTap: () => _onSelectTab(1),
            ),
            const SizedBox(width: 56),
            _NavItem(
              icon: Icons.timeline_rounded,
              label: l10n.navForecast,
              selected: navigationShell.currentIndex == 2,
              onTap: () => _onSelectTab(2),
            ),
            _NavItem(
              icon: Icons.auto_awesome_rounded,
              label: l10n.navAssistant,
              selected: navigationShell.currentIndex == 3,
              onTap: () => _onSelectTab(3),
            ),
          ],
        ),
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final color = selected
        ? theme.colorScheme.primary
        : theme.colorScheme.onSurfaceVariant;

    return Semantics(
      selected: selected,
      button: true,
      label: label,
      child: InkResponse(
        onTap: onTap,
        radius: 28,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minWidth: 56, minHeight: 48),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, color: color, size: 22),
              const SizedBox(height: 2),
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.labelSmall?.copyWith(
                  color: color,
                  fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
