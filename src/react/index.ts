/**
 * @openhw/emulator/react — Optional React/SVG UI adapters (Unified API v1, §4).
 *
 * Uses `react` as a peerDependency only. Core (`src/core/*`) and boards
 * (`src/boards/*`) remain 100% free of React/DOM imports.
 */

import React from 'react';

export { DisplayRenderContext, useDisplayRenderWorker } from '../display/DisplayRenderContext';

export interface ComponentBounds {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export interface ComponentUIShellProps {
    readonly id?: string;
    readonly type?: string;
    readonly label?: string;
    readonly state?: Record<string, unknown>;
    readonly bounds?: ComponentBounds;
    readonly children?: unknown;
}

export function resolveComponentBounds(manifest: {
    w?: number;
    h?: number;
    bounds?: { x?: number; y?: number; w?: number; h?: number };
}): ComponentBounds {
    const w = Number(manifest?.bounds?.w ?? manifest?.w ?? 100);
    const h = Number(manifest?.bounds?.h ?? manifest?.h ?? 64);
    return {
        x: Number(manifest?.bounds?.x ?? 0),
        y: Number(manifest?.bounds?.y ?? 0),
        w: Number.isFinite(w) && w > 0 ? w : 100,
        h: Number.isFinite(h) && h > 0 ? h : 64,
    };
}

export const SvgComponentShell = ({
    label = 'Component',
    type,
    bounds = { x: 0, y: 0, w: 100, h: 64 },
    children,
}: ComponentUIShellProps) => {
    return React.createElement(
        'div',
        {
            style: { position: 'relative', width: bounds.w, height: bounds.h },
            'data-component-type': type,
        },
        React.createElement(
            'svg',
            {
                width: '100%',
                height: '100%',
                viewBox: `0 0 ${bounds.w} ${bounds.h}`,
                style: { display: 'block', pointerEvents: 'none' },
                xmlns: 'http://www.w3.org/2000/svg',
            },
            children ?? [
                React.createElement('rect', {
                    key: 'bg',
                    x: 1,
                    y: 1,
                    width: Math.max(2, bounds.w - 2),
                    height: Math.max(2, bounds.h - 2),
                    rx: 5,
                    fill: '#0f172a',
                    stroke: '#334155',
                }),
                React.createElement(
                    'text',
                    {
                        key: 'lbl',
                        x: 8,
                        y: 20,
                        fill: '#93c5fd',
                        fontSize: 10,
                        fontFamily: 'monospace',
                    },
                    label,
                ),
            ],
        ),
    );
};

export function createComponentShell(
    label: string,
    defaultBounds: { w: number; h: number } = { w: 100, h: 64 },
) {
    return function BoundComponentShell(props: ComponentUIShellProps) {
        return React.createElement(SvgComponentShell, {
            ...props,
            label: props.label ?? label,
            bounds: props.bounds ?? { x: 0, y: 0, ...defaultBounds },
        });
    };
}
