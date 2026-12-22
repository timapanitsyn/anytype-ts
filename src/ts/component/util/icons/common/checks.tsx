import React from 'react';

// Outline geometry from Tabler Icons Checks (MIT), https://tabler.io/icons/icon/checks.
const Checks = (props: React.SVGProps<SVGSVGElement>) => (
	<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...props}>
		<path d="M7 12l5 5l10 -10" />
		<path d="M2 12l5 5m5 -5l5 -5" />
	</svg>
);

export default Checks;
