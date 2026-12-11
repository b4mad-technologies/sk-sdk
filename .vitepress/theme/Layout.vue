<script setup>
import DefaultTheme from "vitepress/theme";
import { useData } from "vitepress";

const { theme } = useData();
</script>

<template>
  <DefaultTheme.Layout>
    <template #nav-bar-content-before>
      <nav class="docs-sites" aria-label="Spellkave documentation sites">
        <a v-for="site in theme.docsSites.sites" :key="site.id" :href="site.url"
          :aria-current="site.id === theme.docsSites.currentId ? 'page' : undefined">
          {{ site.label }}
        </a>
      </nav>
    </template>
    <template #layout-bottom>
      <footer class="docs-build" aria-label="Documentation build">
        <template v-if="theme.buildInfo.revision">
          Revision <a :href="`https://github.com/b4mad-technologies/sk-sdk/commit/${theme.buildInfo.revision}`">{{ theme.buildInfo.revision.slice(0, 7) }}</a>
          <span aria-hidden="true"> · </span>
        </template>
        Built <time :datetime="theme.buildInfo.dateTime">{{ theme.buildInfo.dateLabel }}</time>
      </footer>
    </template>
  </DefaultTheme.Layout>
</template>

<style scoped>
.docs-sites {
  display: flex;
  gap: 12px;
  margin: 0 16px;
  flex-shrink: 0;
  font-size: 13px;
}
.docs-sites a:hover { color: var(--vp-c-brand-1); }
.docs-sites a[aria-current="page"] {
  color: var(--vp-c-brand-1);
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 4px;
}
.docs-build {
  padding: 16px 24px;
  border-top: 1px solid var(--vp-c-divider);
  color: var(--vp-c-text-2);
  font-size: 12px;
  text-align: center;
}
.docs-build a { color: var(--vp-c-brand-1); }
@media (max-width: 479px) {
  .docs-sites { flex-direction: column; gap: 0; margin: 0 4px; font-size: 11px; line-height: 20px; }
}
@media (min-width: 960px) {
  .docs-build { padding-left: calc(var(--vp-sidebar-width) + 24px); }
}
</style>
