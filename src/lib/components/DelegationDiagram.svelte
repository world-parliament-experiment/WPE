<script lang="ts">
	/** Decorative illustration of liquid democracy: votes flow along delegations to whoever votes. */
	let { title = '' }: { title?: string } = $props();
</script>

<svg
	viewBox="0 0 420 300"
	role={title ? 'img' : undefined}
	aria-label={title || undefined}
	aria-hidden={title ? undefined : 'true'}
>
	<defs>
		<marker
			id="arrow"
			viewBox="0 0 10 10"
			refX="8"
			refY="5"
			markerWidth="7"
			markerHeight="7"
			orient="auto-start-reverse"
		>
			<path d="M0 0 10 5 0 10z" fill="#9aa0bd" />
		</marker>
		<linearGradient id="flow" x1="0" x2="1">
			<stop offset="0" stop-color="#009fe3" />
			<stop offset="1" stop-color="#2c2a87" />
		</linearGradient>
	</defs>

	<g fill="none" stroke="#c9ccdc" stroke-width="2" stroke-dasharray="5 6" marker-end="url(#arrow)">
		<path d="M78 70 C130 70 140 120 178 132" class="dash" />
		<path d="M78 150 L176 150" class="dash" />
		<path d="M78 230 C130 230 140 180 178 168" class="dash" />
		<path d="M262 236 C300 236 300 196 318 180" class="dash" />
	</g>
	<path d="M232 150 H312" stroke="url(#flow)" stroke-width="4" stroke-linecap="round" marker-end="url(#arrow)" />

	<!-- delegators -->
	<g font-family="inherit" font-size="13" font-weight="700" text-anchor="middle">
		<circle cx="52" cy="70" r="24" fill="#fde7f0" stroke="#e6007e" stroke-width="2" />
		<text x="52" y="75" fill="#c4006b">A</text>
		<circle cx="52" cy="150" r="24" fill="#fff0dc" stroke="#f39200" stroke-width="2" />
		<text x="52" y="155" fill="#b35f00">B</text>
		<circle cx="52" cy="230" r="24" fill="#eaf5d9" stroke="#95c11f" stroke-width="2" />
		<text x="52" y="235" fill="#4e7a0b">C</text>

		<!-- delegate who votes -->
		<circle cx="205" cy="150" r="32" fill="#eeeefb" stroke="#2c2a87" stroke-width="3" />
		<text x="205" y="156" fill="#2c2a87" font-size="16">D</text>
		<rect x="176" y="188" width="58" height="20" rx="10" fill="#2c2a87" />
		<text x="205" y="202" fill="#fff" font-size="11">×4</text>

		<!-- voter who votes alone, secretly -->
		<circle cx="236" cy="236" r="22" fill="#e3f3fc" stroke="#009fe3" stroke-width="2" />
		<text x="236" y="241" fill="#035b85">E</text>
	</g>

	<!-- ballot box -->
	<g transform="translate(318 112)">
		<rect x="0" y="22" width="78" height="62" rx="10" fill="#fff" stroke="#141833" stroke-width="2.5" />
		<rect x="18" y="22" width="42" height="6" rx="3" fill="#141833" />
		<rect x="24" y="0" width="30" height="34" rx="4" fill="#fff" stroke="#0f8a5f" stroke-width="2.5" class="paper" />
		<path
			d="m31 15 6 6 10-11"
			fill="none"
			stroke="#0f8a5f"
			stroke-width="3"
			stroke-linecap="round"
			stroke-linejoin="round"
			class="paper"
		/>
		<g transform="translate(30 48)" stroke="#6b7090" stroke-width="2" fill="none">
			<rect x="0" y="8" width="18" height="14" rx="3" />
			<path d="M4 8V5a5 5 0 0 1 10 0v3" />
		</g>
	</g>
</svg>

<style>
	svg {
		width: 100%;
		height: auto;
		overflow: visible;
	}
	.dash {
		animation: flow 1.6s linear infinite;
	}
	.paper {
		animation: drop 3s ease-in-out infinite;
	}
	@keyframes flow {
		to {
			stroke-dashoffset: -22;
		}
	}
	@keyframes drop {
		0%,
		15% {
			transform: translateY(-10px);
			opacity: 0;
		}
		35%,
		75% {
			transform: translateY(0);
			opacity: 1;
		}
		100% {
			transform: translateY(14px);
			opacity: 0;
		}
	}
</style>
