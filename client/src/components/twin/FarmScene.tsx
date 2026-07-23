import { Suspense } from 'react'
import { Canvas, events as createPointerEvents } from '@react-three/fiber'
import { OrbitControls, Grid, Billboard, Text } from '@react-three/drei'
import * as THREE from 'three'
import { useHerd } from '@/store/herd'
import Cow3D from './Cow3D'

/**
 * R3F's default pointer compute uses event.offsetX, which breaks under page
 * zoom/CSS transforms (and in embedded previews). Compute NDC from clientX/Y
 * against the tracked canvas bounds instead — robust everywhere.
 */
const twinEvents: Parameters<typeof Canvas>[0]['events'] = (store) => ({
  ...createPointerEvents(store),
  compute: (event, state) => {
    state.pointer.set(
      ((event.clientX - state.size.left) / state.size.width) * 2 - 1,
      -((event.clientY - state.size.top) / state.size.height) * 2 + 1,
    )
    state.raycaster.setFromCamera(state.pointer, state.camera)
  },
})

function Barn({
  position,
  label,
  tone,
}: {
  position: [number, number, number]
  label: string
  tone: string
}) {
  return (
    <group position={position}>
      <mesh position={[0, 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[16, 4, 12]} />
        <meshStandardMaterial color="#0E1826" roughness={0.9} metalness={0.1} />
      </mesh>
      {/* roof */}
      <mesh position={[0, 4.6, 0]} castShadow>
        <boxGeometry args={[16.6, 0.4, 12.6]} />
        <meshStandardMaterial color={tone} emissive={tone} emissiveIntensity={0.25} roughness={0.5} />
      </mesh>
      {/* edge light */}
      <mesh position={[0, 0.06, 0]}>
        <boxGeometry args={[16.4, 0.04, 12.4]} />
        <meshBasicMaterial color={tone} />
      </mesh>
      <Billboard position={[0, 6, 0]}>
        <Text fontSize={1.1} color={tone} anchorX="center">
          {label}
        </Text>
      </Billboard>
    </group>
  )
}

function Gateway({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 3, 0]} castShadow>
        <cylinderGeometry args={[0.15, 0.15, 6, 8]} />
        <meshStandardMaterial color="#16283a" />
      </mesh>
      <mesh position={[0, 6.2, 0]}>
        <sphereGeometry args={[0.4, 16, 16]} />
        <meshStandardMaterial color="#34E7FF" emissive="#34E7FF" emissiveIntensity={1.5} />
      </mesh>
      {[1.2, 2, 2.8].map((r, i) => (
        <mesh key={i} position={[0, 6.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[r, r + 0.06, 40]} />
          <meshBasicMaterial color="#34E7FF" transparent opacity={0.35 - i * 0.1} side={THREE.DoubleSide} />
        </mesh>
      ))}
      <Billboard position={[0, 7.4, 0]}>
        <Text fontSize={0.7} color="#7DF0FF" anchorX="center">
          IoT Gateway
        </Text>
      </Billboard>
    </group>
  )
}

function Herd({ onSelect, selectedId }: { onSelect: (id: string) => void; selectedId: string | null }) {
  const animals = useHerd((s) => s.animals)
  return (
    <>
      {animals.map((a) => (
        <Cow3D key={a.id} animal={a} selected={selectedId === a.id} onSelect={onSelect} />
      ))}
    </>
  )
}

export default function FarmScene({
  onSelect,
  selectedId,
}: {
  onSelect: (id: string) => void
  selectedId: string | null
}) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.8]}
      camera={{ position: [0, 42, 68], fov: 42 }}
      gl={{ antialias: true }}
      events={twinEvents}
      onPointerMissed={() => onSelect('')}
      onCreated={(state) => {
        // R3F occasionally skips its default event hookup when the canvas mounts
        // inside a lazy/Suspense boundary — attach explicitly to the canvas.
        state.events.connect?.(state.gl.domElement)
        // dev-only hook for e2e checks: project world → screen
        if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__twin = state
      }}
    >
      <color attach="background" args={['#05090F']} />
      <fog attach="fog" args={['#05090F', 70, 160]} />

      <ambientLight intensity={0.35} />
      <directionalLight
        position={[30, 50, 20]}
        intensity={1.1}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-70}
        shadow-camera-right={70}
        shadow-camera-top={70}
        shadow-camera-bottom={-70}
      />
      <pointLight position={[-30, 20, -20]} intensity={0.6} color="#34E7FF" />
      <pointLight position={[30, 20, 20]} intensity={0.4} color="#26E0A6" />

      <Suspense fallback={null}>
        {/* ground */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
          <planeGeometry args={[220, 220]} />
          <meshStandardMaterial color="#070C14" roughness={1} />
        </mesh>
        <Grid
          args={[220, 220]}
          cellSize={4}
          cellThickness={0.6}
          cellColor="#12324a"
          sectionSize={20}
          sectionThickness={1}
          sectionColor="#1c4d6b"
          fadeDistance={150}
          fadeStrength={1.5}
          infiniteGrid
          position={[0, 0, 0]}
        />

        <Barn position={[-38, 0, -14]} label="Barn A" tone="#34E7FF" />
        <Barn position={[38, 0, -14]} label="Barn B" tone="#26E0A6" />
        <Gateway position={[0, 0, -2]} />

        {/* pasture marker */}
        <Billboard position={[0, 3, 28]}>
          <Text fontSize={1} color="#7C8C9E" anchorX="center">
            Open Pasture
          </Text>
        </Billboard>

        <Herd onSelect={onSelect} selectedId={selectedId} />
      </Suspense>

      <OrbitControls
        enablePan={false}
        minDistance={30}
        maxDistance={110}
        maxPolarAngle={Math.PI / 2.15}
        autoRotate={!selectedId}
        autoRotateSpeed={0.4}
      />
    </Canvas>
  )
}
