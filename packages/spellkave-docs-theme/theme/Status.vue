<script setup>
import { useData } from "vitepress";
const { theme } = useData();
</script>

<template><div class="docs-status" v-html="theme.docsStatus" /></template>
