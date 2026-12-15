import DefaultTheme from "vitepress/theme";
import Layout from "./Layout.vue";
import Status from "./Status.vue";
import "./site.css";
import "./page-history.css";

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) { app.component("DocsStatus", Status); },
};
