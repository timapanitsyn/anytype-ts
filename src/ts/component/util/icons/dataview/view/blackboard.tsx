import React from 'react';

const positions = [ 13, 23, 33, 43 ];

const Blackboard = (props: React.SVGProps<SVGSVGElement>) => (
	<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56" fill="none" {...props}>
		{positions.flatMap(y => positions.map(x => (
			<circle key={`${x}-${y}`} cx={x} cy={y} r="2.5" fill="url(#paint0_linear_blackboard)" stroke="currentColor" />
		)))}
		<defs>
			<linearGradient id="paint0_linear_blackboard" x1="10" y1="10" x2="46" y2="46" gradientUnits="userSpaceOnUse">
				<stop stopColor="#E9E9E9" />
				<stop offset="1" stopColor="#F2F2F2" stopOpacity="0" />
			</linearGradient>
		</defs>
	</svg>
);

export default Blackboard;
