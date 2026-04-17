import { Canvas } from '@react-three/fiber'
import { Sphere } from '@react-three/drei'

const StaticSphere = () => {
  return (
    <Sphere args={[1, 32, 32]}>
      <meshStandardMaterial color="#3b82f6" />
    </Sphere>
  )
}

const Scene3D = () => {
  return (
    <Canvas style={{ height: '150px', width: '150px' }} camera={{ position: [0, 0, 3] }}>
      <ambientLight intensity={0.5} />
      <pointLight position={[10, 10, 10]} />
      <StaticSphere />
    </Canvas>
  )
}

export default Scene3D