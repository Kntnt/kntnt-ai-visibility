<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	/** The legend of the marks in an answer's text, each drawn as the text draws it. */
</script>

<ul
	aria-label={m.marks_legend()}
	class="answer-text flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-secondary-foreground"
>
	<li><mark class="mark-mention mark-own">{m.legend_own_brand()}</mark></li>
	<li><mark class="mark-mention">{m.legend_competitor()}</mark></li>
	<li>
		<span class="mark-citation mark-own" data-cited={m.mark_cited()}>{m.legend_own_domain()}</span>
	</li>
	<li>
		<span class="mark-citation" data-cited={m.mark_cited()}>{m.legend_competitor_domain()}</span>
	</li>
	<li><span class="mark-address">{m.legend_web_address()}</span></li>
	<li><span class="mark-email">{m.legend_email_address()}</span></li>
</ul>
