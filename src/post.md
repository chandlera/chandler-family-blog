---
title: Chandler Family - Post
layout: default.liquid
pagination:
  data: posts
  size: 1
  alias: post
permalink: 'posts/{{ post.slug }}/'
---

<article class="lg:px-8 max-w-7xl mx-auto px-2 sm:px-6 py-4">
    <header class="lg:text-center max-w-xs flex flex-wrap mx-auto my-0">
        {% if post.image %}
        <figure class="w-full image image-ratio-1-1">
            <img src="{{ post.image }}" class="media" alt="relevant image for blog visual only" />
        </figure>
        {% endif %}
        <h1 class="mt-2 text-3xl leading-8 font-extrabold tracking-tight text-gray-900 sm:text-4xl">{{ post.title }}</h1>
        {% if post.excerpt %}
        <h2 class="mt-4 max-w-2xl text-xl text-gray-500 lg:mx-auto">{{ post.excerpt }}</h2>
        {% endif %}
    </header>

<div class="mt-2 text-base text-gray-500">{{ post.content }}</div>
<a href="/" class="mt-8 flex text-blue-500 underline">Return Home</a>
</article>
