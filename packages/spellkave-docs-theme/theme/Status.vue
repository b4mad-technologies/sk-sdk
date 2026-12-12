<script setup>
import { useData } from "vitepress";
const { frontmatter } = useData();
</script>

<template><div class="docs-status" v-html="frontmatter.docsStatus" /></template>
